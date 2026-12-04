import { bytesFrom, fromBase64Url } from '../domain/bytes.ts';
import type { AsyncSigner, AsyncVerifier } from '../ports/keys.ts';

// Web Crypto's key handle, named without relying on DOM or Node global type declarations.
type WebCryptoKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;

const ED25519 = { name: 'Ed25519' } as const;
// DER prefix that wraps a raw 32-byte Ed25519 seed as PKCS#8, the format Web Crypto imports.
const PKCS8_PREFIX = Uint8Array.of(
  0x30,
  0x2e,
  0x02,
  0x01,
  0x00,
  0x30,
  0x05,
  0x06,
  0x03,
  0x2b,
  0x65,
  0x70,
  0x04,
  0x22,
  0x04,
  0x20,
);

function raw32(value: Uint8Array | string, what: string): Uint8Array<ArrayBuffer> {
  const bytes = bytesFrom(value);
  if (bytes.byteLength !== 32) throw new RangeError(`Ed25519 ${what} must be 32 bytes`);
  return bytes;
}

/** Verifies Ed25519 signatures on Web Crypto. Give this to services that only confirm. */
export class WebCryptoEd25519Verifier implements AsyncVerifier {
  readonly alg = 'EdDSA';
  readonly kid: string;
  readonly #publicKey: Uint8Array<ArrayBuffer>;
  #key: Promise<WebCryptoKey> | undefined;

  constructor(options: { kid: string; publicKey: Uint8Array | string }) {
    this.kid = options.kid;
    this.#publicKey = raw32(options.publicKey, 'public key');
  }

  async verify(data: Uint8Array, signature: Uint8Array): Promise<boolean> {
    if (signature.byteLength !== 64) return false;
    this.#key ??= crypto.subtle.importKey('raw', this.#publicKey, ED25519, false, ['verify']);
    return crypto.subtle.verify(ED25519, await this.#key, Uint8Array.from(signature), Uint8Array.from(data));
  }
}

/**
 * Signs with an Ed25519 private key (raw 32-byte seed) on Web Crypto. It produces the same tokens
 * as `Ed25519Signer`, and also verifies its own.
 */
export class WebCryptoEd25519Signer implements AsyncSigner, AsyncVerifier {
  readonly alg = 'EdDSA';
  readonly kid: string;
  readonly #seed: Uint8Array<ArrayBuffer>;
  #keys:
    | Promise<{ privateKey: WebCryptoKey; verifier: WebCryptoEd25519Verifier; publicKey: Uint8Array }>
    | undefined;

  constructor(options: { kid: string; seed: Uint8Array | string }) {
    this.kid = options.kid;
    this.#seed = raw32(options.seed, 'seed');
  }

  /** The raw 32-byte public key to hand to verifiers. */
  async publicKey(): Promise<Uint8Array> {
    return Uint8Array.from((await this.#load()).publicKey);
  }

  async sign(data: Uint8Array): Promise<Uint8Array> {
    const { privateKey } = await this.#load();
    return new Uint8Array(await crypto.subtle.sign(ED25519, privateKey, Uint8Array.from(data)));
  }

  async verify(data: Uint8Array, signature: Uint8Array): Promise<boolean> {
    return (await this.#load()).verifier.verify(data, signature);
  }

  #load() {
    this.#keys ??= this.#importKeys();
    return this.#keys;
  }

  async #importKeys() {
    const pkcs8 = new Uint8Array(PKCS8_PREFIX.byteLength + 32);
    pkcs8.set(PKCS8_PREFIX);
    pkcs8.set(this.#seed, PKCS8_PREFIX.byteLength);
    const privateKey = await crypto.subtle.importKey('pkcs8', pkcs8, ED25519, false, ['sign']);
    // Web Crypto cannot derive a public key from a private one directly; the JWK export carries it.
    const exportable = await crypto.subtle.importKey('pkcs8', pkcs8, ED25519, true, ['sign']);
    const { x } = await crypto.subtle.exportKey('jwk', exportable);
    if (x === undefined) throw new Error('Web Crypto did not export the Ed25519 public key');
    const publicKey = fromBase64Url(x);
    const verifier = new WebCryptoEd25519Verifier({ kid: this.kid, publicKey });
    return { privateKey, verifier, publicKey };
  }
}
