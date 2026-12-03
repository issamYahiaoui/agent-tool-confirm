// The slice of `node:crypto` that the agent-tool-confirm core uses, for the browser build of the
// playground. HMAC-SHA256 comes from @noble/hashes and randomness from Web Crypto. Ed25519 keys are
// not part of the browser build, so those functions throw a readable error if anything calls them.
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { Buffer, type Bytes } from './buffer.ts';

export function createHmac(algorithm: string, key: Uint8Array) {
  if (algorithm !== 'sha256') throw new Error(`the playground build only has HMAC-SHA256, not ${algorithm}`);
  const mac = hmac.create(sha256, key);
  const handle = {
    update(data: Uint8Array) {
      mac.update(data);
      return handle;
    },
    digest: () => Buffer.from(mac.digest()),
  };
  return handle;
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) throw new RangeError('inputs must have the same length');
  let diff = 0;
  for (let i = 0; i < a.byteLength; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

export function randomBytes(size: number): Bytes {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(size)));
}

function ed25519Unavailable(): never {
  throw new Error('Ed25519 keys are not part of the playground build; it signs with HMAC-SHA256');
}

export const createPrivateKey = ed25519Unavailable;
export const createPublicKey = ed25519Unavailable;
export const sign = ed25519Unavailable;
export const verify = ed25519Unavailable;
export type KeyObject = never;
