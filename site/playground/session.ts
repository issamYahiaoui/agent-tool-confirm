// What the playground does, without the page: one throwaway key, one spent-token store and a
// clock the visitor can move forward. Every check runs through the real Countersign class, from
// the package's `web` entry point: the key signs with the browser's Web Crypto.
import {
  Countersign,
  CountersignError,
  MemorySpentTokenStore,
  WebCryptoHmacKey,
  decodeToken,
  type ErrorCode,
  type Preview,
  type ToolCall,
  type VerifiedCall,
} from 'agent-tool-confirm/web';

export type Outcome =
  | { readonly ok: true; readonly verified: VerifiedCall }
  | { readonly ok: false; readonly code: ErrorCode | 'invalid_input'; readonly message: string };

/** Plain-language reasons for each refusal, shown under the error code. */
export const EXPLANATIONS: Record<ErrorCode | 'invalid_input', string> = {
  invalid_call: 'The call cannot be signed: the tool name or the arguments are not valid.',
  invalid_input: 'The input is not valid.',
  malformed: 'This is not a Countersign token, or it was cut short.',
  unknown_key: 'The token names a key this server does not hold.',
  bad_signature:
    'The signature does not match the payload: the token was changed after signing, or signed with another key.',
  expired: 'The token is past its expiry. The human has to approve a fresh preview.',
  spent: 'This token was already confirmed or rejected. Each token works once.',
  wrong_tool: 'The token covers a different tool than the one being executed.',
  wrong_audience: 'The token is bound to a different approver.',
};

export interface SessionOptions {
  /** 32 or more random bytes for the throwaway HMAC key. */
  readonly secret: Uint8Array;
  /** Wall clock in Unix seconds. The session adds the visitor's fast-forward on top. */
  readonly clock?: () => number;
}

export class PlaygroundSession {
  readonly kid: string;
  readonly #secret: Uint8Array;
  readonly #clock: () => number;
  readonly #countersign: Countersign;
  #offsetSeconds = 0;

  constructor(options: SessionOptions) {
    this.#secret = options.secret;
    this.#clock = options.clock ?? (() => Date.now() / 1000);
    this.kid = `playground-${hex(options.secret.slice(0, 3))}`;
    this.#countersign = new Countersign({
      signer: new WebCryptoHmacKey({ kid: this.kid, secret: options.secret }),
      store: new MemorySpentTokenStore(),
      now: () => this.now(),
    });
  }

  /** The session clock: wall time plus however far the visitor fast-forwarded. */
  now(): number {
    return this.#clock() + this.#offsetSeconds;
  }

  fastForward(seconds: number): void {
    this.#offsetSeconds += seconds;
  }

  async preview(
    call: ToolCall,
    options: { ttlSeconds: number; audience?: string },
  ): Promise<Preview | Outcome> {
    try {
      return await this.#countersign.previewAsync(call, options);
    } catch (error) {
      return refusal(error);
    }
  }

  inspect(token: string): Promise<Outcome> {
    return settle(this.#countersign.inspectAsync(token));
  }

  confirm(token: string, audience?: string): Promise<Outcome> {
    return settle(this.#countersign.confirm(token, audience ? { audience } : {}));
  }

  reject(token: string, audience?: string): Promise<Outcome> {
    return settle(this.#countersign.reject(token, audience ? { audience } : {}));
  }

  /**
   * Signs the same call with a key the server does not hold, under the same key id: what an
   * attacker who guessed the key id but not the secret could produce.
   */
  async forge(call: ToolCall, ttlSeconds: number): Promise<string> {
    const forged = this.#secret.map((byte) => byte ^ 0xff);
    const attacker = new Countersign({
      signer: new WebCryptoHmacKey({ kid: this.kid, secret: forged }),
      store: new MemorySpentTokenStore(),
      now: () => this.now(),
    });
    return (await attacker.previewAsync(call, { ttlSeconds })).token;
  }
}

/**
 * Rewrites the arguments inside a token's payload and keeps the original signature, as a model
 * or a proxy changing the call after the human saw it would.
 */
export function tamper(token: string): { token: string; change: string } {
  const { payload } = decodeToken(token);
  const args: Record<string, unknown> = { ...payload.call.arguments };
  const [key, value] = Object.entries(args)[0] ?? ['injected', undefined];
  let next: unknown;
  if (typeof value === 'number') next = value * 100;
  else if (typeof value === 'string') next = `${value}-attacker`;
  else next = 'attacker';
  args[key] = next;
  const body = toBase64Url(JSON.stringify({ ...payload, call: { ...payload.call, arguments: args } }));
  const [prefix, , signature] = token.split('.');
  return {
    token: `${prefix ?? ''}.${body}.${signature ?? ''}`,
    change: `${key}: ${value === undefined ? '(absent)' : JSON.stringify(value)} → ${JSON.stringify(next)}`,
  };
}

/** The decoded payload of a token, or why it cannot be decoded. Never verifies the signature. */
export function decodePayload(
  token: string,
): { ok: true; payload: unknown } | { ok: false; message: string } {
  try {
    return { ok: true, payload: decodeToken(token).payload };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

/** The payload as indented JSON, or the reason it cannot be read. */
export function describeToken(token: string): string {
  const decoded = decodePayload(token);
  return decoded.ok ? JSON.stringify(decoded.payload, null, 2) : decoded.message;
}

export function isPreview(value: Preview | Outcome): value is Preview {
  return 'token' in value;
}

async function settle(pending: Promise<VerifiedCall>): Promise<Outcome> {
  try {
    return { ok: true, verified: await pending };
  } catch (error) {
    return refusal(error);
  }
}

function refusal(error: unknown): Outcome {
  if (error instanceof CountersignError) return { ok: false, code: error.code, message: error.message };
  return { ok: false, code: 'invalid_input', message: readableMessage(error) };
}

/** Validation errors from the core list their issues; show those rather than the raw JSON. */
function readableMessage(error: unknown): string {
  const issues = (error as { issues?: { message?: unknown; path?: unknown[] }[] } | null)?.issues;
  if (Array.isArray(issues) && issues.length > 0) {
    return issues.map((issue) => String(issue.message)).join('; ');
  }
  return error instanceof Error ? error.message : String(error);
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
