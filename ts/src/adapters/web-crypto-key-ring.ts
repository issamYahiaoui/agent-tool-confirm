import {
  DEFAULT_KEY_RING_VARIABLE,
  buildKeyRing,
  keyRingJsonFrom,
  parseKeyRing,
  type KeyRingEntry,
} from '../config/key-ring.ts';
import type { AsyncSigner, AsyncVerifier } from '../ports/keys.ts';
import { WebCryptoEd25519Signer, WebCryptoEd25519Verifier } from './web-crypto-ed25519-key.ts';
import { WebCryptoHmacKey } from './web-crypto-hmac-key.ts';

/** Web Crypto keys from configuration: spread it into `new Countersign({ ...ring, store })`. */
export interface WebKeyRing {
  /** The active key. It signs new tokens (use `previewAsync`) and verifies them. */
  readonly signer: AsyncSigner;
  /** Every other key: accepted when verifying, never used to sign. */
  readonly verifiers: AsyncVerifier[];
}

function signerFor(entry: KeyRingEntry): AsyncSigner {
  if (entry.alg === 'HS256') return new WebCryptoHmacKey({ kid: entry.kid, secret: entry.secret });
  return new WebCryptoEd25519Signer({ kid: entry.kid, seed: entry.seed ?? '' });
}

function verifierFor(entry: KeyRingEntry): AsyncVerifier {
  if (entry.alg === 'HS256') return new WebCryptoHmacKey({ kid: entry.kid, secret: entry.secret });
  if (entry.seed !== undefined) return new WebCryptoEd25519Signer({ kid: entry.kid, seed: entry.seed });
  return new WebCryptoEd25519Verifier({ kid: entry.kid, publicKey: entry.publicKey ?? '' });
}

/** Builds Web Crypto keys from a key ring written as JSON. Same format as `keyRingFromJson`. */
export function webKeyRingFromJson(json: string): WebKeyRing {
  return buildKeyRing(parseKeyRing(json), { signer: signerFor, verifier: verifierFor });
}

/**
 * `webKeyRingFromJson` on a variable of an environment object, such as a Worker's `env`
 * (a secret set with `wrangler secret put COUNTERSIGN_KEYS`).
 */
export function webKeyRingFromEnv(
  env: Readonly<Record<string, unknown>>,
  variable: string = DEFAULT_KEY_RING_VARIABLE,
): WebKeyRing {
  return webKeyRingFromJson(keyRingJsonFrom(env, variable));
}
