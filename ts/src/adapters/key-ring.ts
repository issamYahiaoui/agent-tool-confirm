import {
  DEFAULT_KEY_RING_VARIABLE,
  buildKeyRing,
  keyRingJsonFrom,
  parseKeyRing,
  type KeyRingEntry,
} from '../config/key-ring.ts';
import type { Signer, Verifier } from '../ports/keys.ts';
import { Ed25519Signer, Ed25519Verifier } from './ed25519-key.ts';
import { HmacKey } from './hmac-key.ts';

/** Keys from configuration: spread it into `new Countersign({ ...ring, store })`. */
export interface KeyRing {
  /** The active key. It signs new tokens and verifies them. */
  readonly signer: Signer;
  /** Every other key: accepted when verifying, never used to sign. */
  readonly verifiers: Verifier[];
}

export interface KeyRingFromEnvOptions {
  /** Variable holding the ring's JSON. Default `COUNTERSIGN_KEYS`. */
  readonly variable?: string;
  /** Where to read it. Default `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

function signerFor(entry: KeyRingEntry): Signer {
  if (entry.alg === 'HS256') return new HmacKey({ kid: entry.kid, secret: entry.secret });
  return new Ed25519Signer({ kid: entry.kid, seed: entry.seed ?? '' });
}

function verifierFor(entry: KeyRingEntry): Verifier {
  if (entry.alg === 'HS256') return new HmacKey({ kid: entry.kid, secret: entry.secret });
  if (entry.seed !== undefined) return new Ed25519Signer({ kid: entry.kid, seed: entry.seed });
  return new Ed25519Verifier({ kid: entry.kid, publicKey: entry.publicKey ?? '' });
}

/** Builds `node:crypto` keys, which sign synchronously, from a key ring written as JSON. */
export function keyRingFromJson(json: string): KeyRing {
  return buildKeyRing(parseKeyRing(json), { signer: signerFor, verifier: verifierFor });
}

/** `keyRingFromJson` on the `COUNTERSIGN_KEYS` environment variable (or the one you name). */
export function keyRingFromEnv(options: KeyRingFromEnvOptions = {}): KeyRing {
  const variable = options.variable ?? DEFAULT_KEY_RING_VARIABLE;
  return keyRingFromJson(keyRingJsonFrom(options.env ?? process.env, variable));
}
