import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Signer, Verifier } from '../ports/keys.ts';

const MIN_SECRET_BYTES = 32;

/** An HMAC-SHA256 key. The same object signs and verifies. */
export class HmacKey implements Signer, Verifier {
  readonly alg = 'HS256';
  readonly kid: string;
  readonly #secret: Uint8Array;

  constructor(options: { kid: string; secret: Uint8Array | string }) {
    const secret =
      typeof options.secret === 'string' ? Buffer.from(options.secret, 'base64url') : options.secret;
    if (secret.byteLength < MIN_SECRET_BYTES) {
      throw new RangeError(`HMAC secret must be at least ${MIN_SECRET_BYTES} bytes`);
    }
    this.kid = options.kid;
    this.#secret = Uint8Array.from(secret);
  }

  sign(data: Uint8Array): Uint8Array {
    return createHmac('sha256', this.#secret).update(data).digest();
  }

  verify(data: Uint8Array, signature: Uint8Array): boolean {
    const expected = this.sign(data);
    return signature.byteLength === expected.byteLength && timingSafeEqual(signature, expected);
  }
}
