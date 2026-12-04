import { bytesFrom } from '../domain/bytes.ts';
import type { AsyncSigner, AsyncVerifier } from '../ports/keys.ts';

// Web Crypto's key handle, named without relying on DOM or Node global type declarations.
type WebCryptoKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;

const MIN_SECRET_BYTES = 32;
const ALGORITHM = { name: 'HMAC', hash: 'SHA-256' } as const;

/**
 * An HMAC-SHA256 key on Web Crypto (`crypto.subtle`), for Workers, Deno, browsers and Node. It
 * produces the same tokens as `HmacKey`. The same object signs and verifies, asynchronously.
 */
export class WebCryptoHmacKey implements AsyncSigner, AsyncVerifier {
  readonly alg = 'HS256';
  readonly kid: string;
  readonly #secret: Uint8Array<ArrayBuffer>;
  #key: Promise<WebCryptoKey> | undefined;

  constructor(options: { kid: string; secret: Uint8Array | string }) {
    const secret = bytesFrom(options.secret);
    if (secret.byteLength < MIN_SECRET_BYTES) {
      throw new RangeError(`HMAC secret must be at least ${MIN_SECRET_BYTES} bytes`);
    }
    this.kid = options.kid;
    this.#secret = secret;
  }

  async sign(data: Uint8Array): Promise<Uint8Array> {
    const signature = await crypto.subtle.sign('HMAC', await this.#cryptoKey(), Uint8Array.from(data));
    return new Uint8Array(signature);
  }

  /** Web Crypto compares HMAC signatures in constant time. */
  async verify(data: Uint8Array, signature: Uint8Array): Promise<boolean> {
    if (signature.byteLength !== 32) return false;
    return crypto.subtle.verify(
      'HMAC',
      await this.#cryptoKey(),
      Uint8Array.from(signature),
      Uint8Array.from(data),
    );
  }

  #cryptoKey(): Promise<WebCryptoKey> {
    this.#key ??= crypto.subtle.importKey('raw', this.#secret, ALGORITHM, false, ['sign', 'verify']);
    return this.#key;
  }
}
