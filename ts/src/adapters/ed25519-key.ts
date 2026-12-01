import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';
import type { Signer, Verifier } from '../ports/keys.ts';

// DER prefixes that wrap a raw 32-byte Ed25519 seed (PKCS#8) or public key (SPKI).
const PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function raw32(value: Uint8Array | string, what: string): Buffer {
  const bytes = typeof value === 'string' ? Buffer.from(value, 'base64url') : Buffer.from(value);
  if (bytes.byteLength !== 32) throw new RangeError(`Ed25519 ${what} must be 32 bytes`);
  return bytes;
}

/** Verifies Ed25519 signatures with a public key. Give this to services that only confirm. */
export class Ed25519Verifier implements Verifier {
  readonly alg = 'EdDSA';
  readonly kid: string;
  readonly #key: KeyObject;

  constructor(options: { kid: string; publicKey: Uint8Array | string }) {
    this.kid = options.kid;
    const der = Buffer.concat([SPKI_PREFIX, raw32(options.publicKey, 'public key')]);
    this.#key = createPublicKey({ key: der, format: 'der', type: 'spki' });
  }

  verify(data: Uint8Array, signature: Uint8Array): boolean {
    return signature.byteLength === 64 && verify(null, data, this.#key, signature);
  }
}

/** Signs with an Ed25519 private key (raw 32-byte seed). Also verifies its own tokens. */
export class Ed25519Signer implements Signer, Verifier {
  readonly alg = 'EdDSA';
  readonly kid: string;
  readonly publicKey: Uint8Array;
  readonly #key: KeyObject;
  readonly #verifier: Ed25519Verifier;

  constructor(options: { kid: string; seed: Uint8Array | string }) {
    this.kid = options.kid;
    const der = Buffer.concat([PKCS8_PREFIX, raw32(options.seed, 'seed')]);
    this.#key = createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
    const spki = createPublicKey(this.#key).export({ format: 'der', type: 'spki' });
    this.publicKey = Uint8Array.from(spki.subarray(SPKI_PREFIX.byteLength));
    this.#verifier = new Ed25519Verifier({ kid: this.kid, publicKey: this.publicKey });
  }

  sign(data: Uint8Array): Uint8Array {
    return sign(null, data, this.#key);
  }

  verify(data: Uint8Array, signature: Uint8Array): boolean {
    return this.#verifier.verify(data, signature);
  }
}
