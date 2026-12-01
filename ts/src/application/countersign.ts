import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import {
  BadSignatureError,
  InvalidToolCallError,
  TokenExpiredError,
  TokenSpentError,
  ToolMismatchError,
  UnknownKeyError,
} from '../domain/errors.ts';
import { toolCallSchema, type ToolCall } from '../domain/tool-call.ts';
import { assembleToken, decodeToken, signingInputFor, type TokenPayload } from '../domain/token.ts';
import type { Signer, Verifier } from '../ports/keys.ts';
import type { SpentTokenStore } from '../ports/spent-token-store.ts';

const DEFAULT_TTL_SECONDS = 300;
const MAX_TTL_SECONDS = 86_400;

export interface CountersignOptions {
  /** Key that signs new tokens. If it can also verify, it is added to the verifiers. */
  readonly signer: Signer;
  /** Extra keys accepted when verifying, for example the previous key during rotation. */
  readonly verifiers?: readonly Verifier[];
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
}

/** A verified token. `call` is the call the human saw, never anything the model resent. */
export interface VerifiedCall {
  readonly call: ToolCall;
  readonly jti: string;
  readonly kid: string;
  readonly issuedAt: number;
  readonly expiresAt: number;
}

export interface SpendOptions {
  /** Tool the caller is about to execute. A token for any other tool is refused unspent. */
  readonly tool?: string;
}

const ttlSchema = z.number().int().min(1).max(MAX_TTL_SECONDS);

/**
 * Signs a tool call at preview time and releases it, once, at confirmation time.
 * The model never resubmits arguments: `confirm` returns the call stored in the token.
 */
export class Countersign {
  readonly #signer: Signer;
  readonly #verifiers: ReadonlyMap<string, Verifier>;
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
    this.#newTokenId = options.newTokenId ?? (() => randomBytes(16).toString('base64url'));
  }

  /** Signs the exact call into a short-lived, single-use token. */
  preview(call: ToolCall, options: { ttlSeconds?: number } = {}): Preview {
    const parsed = toolCallSchema.safeParse(call);
    if (!parsed.success) throw new InvalidToolCallError(z.prettifyError(parsed.error));
    const ttl = ttlSchema.parse(options.ttlSeconds ?? this.#ttl);
    const iat = Math.floor(this.#now());
    const payload: TokenPayload = {
      v: 1,
      alg: this.#signer.alg,
      kid: this.#signer.kid,
      jti: this.#newTokenId(),
      iat,
      exp: iat + ttl,
      call: parsed.data,
    };
    const signingInput = signingInputFor(payload);
    const signature = this.#signer.sign(Buffer.from(signingInput, 'ascii'));
    return {
      token: assembleToken(signingInput, signature),
      call: payload.call,
      jti: payload.jti,
      issuedAt: payload.iat,
      expiresAt: payload.exp,
    };
  }

  /** Verifies signature and expiry without spending the token. Use it to render the approval card. */
  inspect(token: string): VerifiedCall {
    const { payload, signingInput, signature } = decodeToken(token);
    const verifier = this.#verifiers.get(payload.kid);
    if (!verifier || verifier.alg !== payload.alg) {
      throw new UnknownKeyError(`no ${payload.alg} key with id "${payload.kid}"`);
    }
    if (!verifier.verify(signingInput, signature)) {
      throw new BadSignatureError('signature does not match the token payload');
    }
    if (this.#now() > payload.exp + this.#leeway) {
      throw new TokenExpiredError(`token expired at ${new Date(payload.exp * 1000).toISOString()}`);
    }
    return {
      call: payload.call,
      jti: payload.jti,
      kid: payload.kid,
      issuedAt: payload.iat,
      expiresAt: payload.exp,
    };
  }

  /**
   * The human approved: verify, spend, and return the call for the server to execute.
   * Pass `tool` to refuse a token minted for a different tool, before it is spent.
   */
  confirm(token: string, options: SpendOptions = {}): Promise<VerifiedCall> {
    return this.#spend(token, options);
  }

  /** The human rejected: verify and spend, so the token can never be confirmed later. */
  reject(token: string, options: SpendOptions = {}): Promise<VerifiedCall> {
    return this.#spend(token, options);
  }

  async #spend(token: string, options: SpendOptions): Promise<VerifiedCall> {
    const verified = this.inspect(token);
    if (options.tool !== undefined && options.tool !== verified.call.name) {
      throw new ToolMismatchError(`token covers "${verified.call.name}", not "${options.tool}"`);
    }
    const fresh = await this.#store.markSpent(verified.jti, verified.expiresAt + this.#leeway);
    if (!fresh) throw new TokenSpentError(`token ${verified.jti} was already used`);
    return verified;
  }
}

function indexVerifiers(signer: Signer, extra: readonly Verifier[]): Map<string, Verifier> {
  const all = isVerifier(signer) ? [signer, ...extra] : [...extra];
  const byKid = new Map<string, Verifier>();
  for (const verifier of all) {
    if (byKid.has(verifier.kid)) throw new RangeError(`duplicate key id "${verifier.kid}"`);
    byKid.set(verifier.kid, verifier);
  }
  return byKid;
}

function isVerifier(value: Signer): value is Signer & Verifier {
  return typeof (value as Partial<Verifier>).verify === 'function';
}
