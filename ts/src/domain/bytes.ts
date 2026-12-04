// Byte helpers built on what every JavaScript runtime has (TextEncoder, atob, Web Crypto), so the
// core runs on Node, Workers, Deno and in a browser without Node's Buffer.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** UTF-8 bytes of a string. */
export function utf8(text: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(text);
}

/** A string from UTF-8 bytes. Invalid sequences become U+FFFD, as with Node's Buffer. */
export function fromUtf8(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// Every pair of base64url characters, indexed by the 12 bits they encode.
const PAIRS: string[] = [];
for (const first of ALPHABET) for (const second of ALPHABET) PAIRS.push(first + second);

/** Unpadded base64url, as used in every token segment. */
export function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += (PAIRS[n >> 12] ?? '') + (PAIRS[n & 4095] ?? '');
  }
  const rest = bytes.length - i;
  if (rest === 0) return out;
  const n = ((bytes[i] ?? 0) << 16) | ((rest === 2 ? (bytes[i + 1] ?? 0) : 0) << 8);
  out += PAIRS[n >> 12] ?? '';
  return rest === 2 ? out + ALPHABET.charAt((n >> 6) & 63) : out;
}

/**
 * Decodes base64url, padded or not. Throws a RangeError on characters outside the alphabet or a
 * length no encoder produces. Unused trailing bits are ignored, as Node's Buffer does.
 */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const unpadded = text.replace(/=+$/, '');
  if (!/^[A-Za-z0-9_-]*$/.test(unpadded) || unpadded.length % 4 === 1) {
    throw new RangeError('not base64url');
  }
  const binary = atob(unpadded.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Bytes from a base64url string, or a copy of the given bytes. */
export function bytesFrom(value: Uint8Array | string): Uint8Array<ArrayBuffer> {
  return typeof value === 'string' ? fromBase64Url(value) : Uint8Array.from(value);
}

/** `size` bytes from the runtime's cryptographic random source. */
export function randomBytes(size: number): Uint8Array<ArrayBuffer> {
  return globalThis.crypto.getRandomValues(new Uint8Array(size));
}
