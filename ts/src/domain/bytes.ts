// Byte helpers built on what every JavaScript runtime has (TextEncoder, btoa, atob), so the core
// runs on Node, Workers, Deno and in a browser without Node's Buffer.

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

/** Unpadded base64url, as used in every token segment. */
export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Decodes base64url, padded or not. Throws a RangeError on characters outside the alphabet or a
 * length no encoder produces.
 */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const unpadded = text.replace(/=+$/, '');
  if (!/^[A-Za-z0-9_-]*$/.test(unpadded) || unpadded.length % 4 === 1) {
    throw new RangeError('not base64url');
  }
  const base64 = unpadded.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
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
