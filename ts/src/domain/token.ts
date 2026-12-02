import { z } from 'zod';
import { canonicalJson } from './canonical-json.ts';
import { MalformedTokenError } from './errors.ts';
import { toolCallSchema, type ToolCall } from './tool-call.ts';

/** Token prefix and format version. Bump it when the payload layout changes. */
export const TOKEN_PREFIX = 'ctsg1';
/** Longest audience (approver id) a token can be bound to. */
export const MAX_AUDIENCE_LENGTH = 256;
/** Upper bound on an encoded token, checked before any decoding work. */
export const MAX_TOKEN_LENGTH = 64 * 1024;

export type Algorithm = 'HS256' | 'EdDSA';

/** An approver id a token can be bound to. */
export const audienceSchema = z.string().min(1).max(MAX_AUDIENCE_LENGTH);

const payloadSchema = z.strictObject({
  v: z.literal(1),
  alg: z.enum(['HS256', 'EdDSA']),
  kid: z.string().min(1).max(64),
  jti: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().nonnegative(),
  aud: audienceSchema.optional(),
  call: toolCallSchema,
});

/** Everything a token carries. All of it is covered by the signature. */
export interface TokenPayload {
  readonly v: 1;
  readonly alg: Algorithm;
  readonly kid: string;
  /** Unique token id; the spent-token store keys on it. */
  readonly jti: string;
  /** Issued at, Unix seconds. */
  readonly iat: number;
  /** Expires at, Unix seconds. */
  readonly exp: number;
  /** Who may confirm: for example the approving user's id. Absent on unbound tokens. */
  readonly aud?: string;
  readonly call: ToolCall;
}

/** A token split into the bytes that were signed and the signature over them. */
export interface DecodedToken {
  readonly payload: TokenPayload;
  readonly signingInput: Uint8Array;
  readonly signature: Uint8Array;
}

export function signingInputFor(payload: TokenPayload): string {
  return `${TOKEN_PREFIX}.${toBase64Url(canonicalJson(payload))}`;
}

export function assembleToken(signingInput: string, signature: Uint8Array): string {
  return `${signingInput}.${Buffer.from(signature).toString('base64url')}`;
}

/** Parses a token without trusting it. The caller must verify the signature before using it. */
export function decodeToken(token: unknown): DecodedToken {
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) {
    throw new MalformedTokenError('token must be a string under 64 KiB');
  }
  const parts = token.split('.');
  const [prefix, body, sig] = parts;
  if (parts.length !== 3 || prefix !== TOKEN_PREFIX || !body || !sig) {
    throw new MalformedTokenError(`token must look like ${TOKEN_PREFIX}.<payload>.<signature>`);
  }
  if (!isBase64Url(body) || !isBase64Url(sig)) {
    throw new MalformedTokenError('token segments must be unpadded base64url');
  }
  const payload = parsePayload(Buffer.from(body, 'base64url').toString('utf8'));
  return {
    payload,
    signingInput: Buffer.from(`${prefix}.${body}`, 'ascii'),
    signature: Buffer.from(sig, 'base64url'),
  };
}

function parsePayload(json: string): TokenPayload {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new MalformedTokenError('token payload is not JSON');
  }
  const parsed = payloadSchema.safeParse(raw);
  if (!parsed.success) {
    throw new MalformedTokenError(`token payload is invalid: ${z.prettifyError(parsed.error)}`);
  }
  const { aud, ...rest } = parsed.data;
  return aud === undefined ? rest : { ...rest, aud };
}

function toBase64Url(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64url');
}

function isBase64Url(segment: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(segment) && segment.length % 4 !== 1;
}
