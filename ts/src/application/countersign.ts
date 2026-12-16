import { z } from 'zod';
import { randomBytes, toBase64Url, utf8 } from '../domain/bytes.ts';
import {
  AudienceMismatchError,
  BadSignatureError,
  InvalidToolCallError,
  TokenExpiredError,
  TokenSpentError,
  ToolMismatchError,
  UnknownKeyError,
} from '../domain/errors.ts';
import { toolCallSchema, type ToolCall } from '../domain/tool-call.ts';
import {
  assembleToken,
  audienceSchema,
  decodeToken,
  signingInputFor,
  type DecodedToken,
  type TokenPayload,
} from '../domain/token.ts';
import type { AnySigner, AnyVerifier } from '../ports/keys.ts';
import type { SpentTokenStore } from '../ports/spent-token-store.ts';

const DEFAULT_TTL_SECONDS = 300;
const MAX_TTL_SECONDS = 86_400;

export interface CountersignOptions {
  /**
   * Key that signs new tokens. If it can also verify, it is added to the verifiers. A Web Crypto
   * key signs asynchronously: use `previewAsync` and `inspectAsync` with it.
   */
  readonly signer: AnySigner;
  /** Extra keys accepted when verifying, for example the previous key during rotation. */
  readonly verifiers?: readonly AnyVerifier[];
  /** Where spent token ids are recorded. */
  readonly store: SpentTokenStore;
  /** How long a preview stays confirmable. Default 300 seconds, at most one day. */
  readonly ttlSeconds?: number;
  /** Clock skew tolerated on expiry, in seconds. Default 0. */
  readonly leewaySeconds?: number;
  /** Current time in Unix seconds. Injected for tests. */
  readonly now?: () => number;
  /** Generates a token id: 16 random bytes, base64url. Injected for test vectors. */
  readonly newTokenId?: () => string;
}

/** What `preview` hands back: the token to show the human, and what it covers. */
export interface Preview {
  readonly token: string;
  readonly call: ToolCall;
  readonly jti: string;
  readonly issuedAt: number;
  readonly expiresAt: number;
  /** The approver the token is bound to, if any. */
  readonly audience?: string;
}

export interface PreviewOptions {
  /** Overrides the instance TTL for this token, in seconds. */
  readonly ttlSeconds?: number;
  /**
   * Binds the token to one approver, for example the user id of the person who must approve.
   * `confirm` and `reject` then require the same value and refuse anyone else as `wrong_audience`.
   */
  readonly audience?: string;
}

/** A verified token. `call` is the call the human saw, never anything the model resent. */
export interface VerifiedCall {
  readonly call: ToolCall;
  readonly jti: string;
  readonly kid: string;
  readonly issuedAt: number;
  readonly expiresAt: number;
  /** The approver the token is bound to, if any. */
  readonly audience?: string;
}

export interface InspectOptions {
  /** The approver looking at the token. If given and the token is bound to someone else, it is refused. */
  readonly audience?: string;
}

export interface SpendOptions {
  /** Tool the caller is about to execute. A token for any other tool is refused unspent. */
  readonly tool?: string;
  /**
   * The approver confirming, for example the authenticated user id. Required for a token bound
   * to an audience: a missing or different value is refused as `wrong_audience`, unspent.
   * Ignored for an unbound token.
   */
  readonly audience?: string;
}

const ttlSchema = z.number().int().min(1).max(MAX_TTL_SECONDS);

/**
 * Signs a tool call at preview time and releases it, once, at confirmation time.
 * The model never resubmits arguments: `confirm` returns the call stored in the token.
 */
export class Countersign {
  readonly #signer: AnySigner;
  readonly #verifiers: ReadonlyMap<string, AnyVerifier>;
  readonly #store: SpentTokenStore;
  readonly #ttl: number;
  readonly #leeway: number;
  readonly #now: () => number;
  readonly #newTokenId: () => string;

  constructor(options: CountersignOptions) {
    this.#signer = options.signer;
    this.#verifiers = indexVerifiers(options.signer, options.verifiers ?? []);
    this.#store = options.store;
    this.#ttl = ttlSchema.parse(options.ttlSeconds ?? DEFAULT_TTL_SECONDS);
    this.#leeway = z
      .number()
      .int()
      .min(0)
      .max(300)
      .parse(options.leewaySeconds ?? 0);
    this.#now = options.now ?? (() => Date.now() / 1000);
    this.#newTokenId = options.newTokenId ?? (() => toBase64Url(randomBytes(16)));
  }

  /**
   * Signs the exact call into a short-lived, single-use token. Needs a synchronous signer such as
   * `HmacKey`; with a Web Crypto key, use `previewAsync`.
   */
  preview(call: ToolCall, options: PreviewOptions = {}): Preview {
    const payload = this.#payloadFor(call, options);
    const signingInput = signingInputFor(payload);
    const signature = this.#signer.sign(utf8(signingInput));
    if (!(signature instanceof Uint8Array)) {
      void signature.catch(() => undefined);
      throw new TypeError(`key "${this.#signer.kid}" signs asynchronously; use previewAsync`);
    }
    return previewOf(payload, assembleToken(signingInput, signature));
  }

  /** `preview` for any signer, including Web Crypto keys that sign asynchronously. */
  async previewAsync(call: ToolCall, options: PreviewOptions = {}): Promise<Preview> {
    const payload = this.#payloadFor(call, options);
    const signingInput = signingInputFor(payload);
    const signature = await this.#signer.sign(utf8(signingInput));
    return previewOf(payload, assembleToken(signingInput, signature));
  }

  #payloadFor(call: ToolCall, options: PreviewOptions): TokenPayload {
    const parsed = toolCallSchema.safeParse(call);
    if (!parsed.success) throw new InvalidToolCallError(z.prettifyError(parsed.error));
    const ttl = ttlSchema.parse(options.ttlSeconds ?? this.#ttl);
    const audience = options.audience === undefined ? undefined : audienceSchema.parse(options.audience);
    const iat = Math.floor(this.#now());
    return {
      v: 1,
      alg: this.#signer.alg,
      kid: this.#signer.kid,
      jti: this.#newTokenId(),
      iat,
      exp: iat + ttl,
      ...(audience === undefined ? {} : { aud: audience }),
      call: parsed.data,
    };
  }

  /**
   * Verifies signature and expiry without spending the token. Use it to render the approval card.
   * Pass `audience` to also refuse a token bound to a different approver. Needs a synchronous
   * verifier for the token's key; with a Web Crypto key, use `inspectAsync`.
   */
  inspect(token: string, options: InspectOptions = {}): VerifiedCall {
    const { decoded, verifier } = this.#decode(token);
    const valid = verifier.verify(decoded.signingInput, decoded.signature);
    if (typeof valid !== 'boolean') {
      void valid.catch(() => undefined);
      throw new TypeError(`key "${verifier.kid}" verifies asynchronously; use inspectAsync`);
    }
    return this.#accept(decoded.payload, valid, options);
  }

  /** `inspect` for any verifier, including Web Crypto keys that verify asynchronously. */
  async inspectAsync(token: string, options: InspectOptions = {}): Promise<VerifiedCall> {
    const { decoded, verifier } = this.#decode(token);
    const valid = await verifier.verify(decoded.signingInput, decoded.signature);
    return this.#accept(decoded.payload, valid, options);
  }

  #decode(token: string): { decoded: DecodedToken; verifier: AnyVerifier } {
    const decoded = decodeToken(token);
    const { alg, kid } = decoded.payload;
    const verifier = this.#verifiers.get(kid);
    if (!verifier || verifier.alg !== alg) {
      throw new UnknownKeyError(`no ${alg} key with id "${kid}"`);
    }
    return { decoded, verifier };
  }

  #accept(payload: TokenPayload, validSignature: boolean, options: InspectOptions): VerifiedCall {
    if (!validSignature) {
      throw new BadSignatureError('signature does not match the token payload');
    }
    if (this.#now() > payload.exp + this.#leeway) {
      throw new TokenExpiredError(`token expired at ${new Date(payload.exp * 1000).toISOString()}`);
    }
    if (options.audience !== undefined) checkAudience(payload.aud, options.audience);
    return {
      call: payload.call,
      jti: payload.jti,
      kid: payload.kid,
      issuedAt: payload.iat,
      expiresAt: payload.exp,
      ...(payload.aud === undefined ? {} : { audience: payload.aud }),
    };
  }

  /**
   * The human approved: verify, spend, and return the call for the server to execute.
   * Pass `tool` to refuse a token minted for a different tool, and `audience` (the approver)
   * for a token bound at preview; both are checked before the token is spent.
   */
  confirm(token: string, options: SpendOptions = {}): Promise<VerifiedCall> {
    return this.#spend(token, options);
  }

  /** The human rejected: verify and spend, so the token can never be confirmed later. */
  reject(token: string, options: SpendOptions = {}): Promise<VerifiedCall> {
    return this.#spend(token, options);
  }

  /**
   * Deletes spent-token records that can no longer matter: their token has expired, leeway
   * included, by this instance's clock. Returns how many were removed. Safe to call at any time;
   * `schedulePurge` (or the NestJS module's `purge` option) calls it on an interval.
   */
  purgeExpired(): Promise<number> {
    return this.#store.purgeExpired(Math.floor(this.#now()));
  }

  async #spend(token: string, options: SpendOptions): Promise<VerifiedCall> {
    const verified = await this.inspectAsync(token);
    if (options.tool !== undefined && options.tool !== verified.call.name) {
      throw new ToolMismatchError(`token covers "${verified.call.name}", not "${options.tool}"`);
    }
    checkAudience(verified.audience, options.audience);
    const fresh = await this.#store.markSpent(verified.jti, verified.expiresAt + this.#leeway);
    if (!fresh) throw new TokenSpentError(`token ${verified.jti} was already used`);
    return verified;
  }
}

function previewOf(payload: TokenPayload, token: string): Preview {
  return {
    token,
    call: payload.call,
    jti: payload.jti,
    issuedAt: payload.iat,
    expiresAt: payload.exp,
    ...(payload.aud === undefined ? {} : { audience: payload.aud }),
  };
}

/** A bound token needs the same approver; an unbound token accepts anyone. */
function checkAudience(bound: string | undefined, presented: string | undefined): void {
  if (bound === undefined || presented === bound) return;
  throw new AudienceMismatchError(
    presented === undefined
      ? 'token is bound to an approver; pass the audience to confirm it'
      : 'token is bound to a different approver',
  );
}

function indexVerifiers(signer: AnySigner, extra: readonly AnyVerifier[]): Map<string, AnyVerifier> {
  const all = isVerifier(signer) ? [signer, ...extra] : [...extra];
  const byKid = new Map<string, AnyVerifier>();
  for (const verifier of all) {
    if (byKid.has(verifier.kid)) throw new RangeError(`duplicate key id "${verifier.kid}"`);
    byKid.set(verifier.kid, verifier);
  }
  return byKid;
}

function isVerifier(value: AnySigner): value is AnySigner & AnyVerifier {
  return typeof (value as Partial<AnyVerifier>).verify === 'function';
}
