// Byte helpers for the token format. They need nothing from Node: where the runtime has a native
// Buffer (Node, Bun) they use it, because it is several times faster on these short strings, and
// elsewhere (Workers, Deno, browsers) they fall back to TextEncoder, atob and a lookup table.
// Both paths produce identical bytes; the tests check them against each other.

/** The conversions the token format needs. */
export interface Codec {
  utf8(text: string): Uint8Array;
  fromUtf8(bytes: Uint8Array): string;
  toBase64Url(bytes: Uint8Array): string;
  /** Expects text already checked against the base64url alphabet. */
  decodeBase64Url(text: string): Uint8Array;
}

/** The slice of Node's Buffer the fast path uses. */
export interface NativeBuffer {
  from(value: string, encoding: 'utf8' | 'base64url'): Uint8Array;
  from(value: Uint8Array): Uint8Array & { toString(encoding: 'utf8' | 'base64url'): string };
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
// Every pair of base64url characters, indexed by the 12 bits they encode.
const PAIRS: string[] = [];
for (const first of ALPHABET) for (const second of ALPHABET) PAIRS.push(first + second);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Works in every runtime. */
export const portableCodec: Codec = {
  utf8: (text) => encoder.encode(text),
  // Invalid sequences become U+FFFD, as with Buffer.
  fromUtf8: (bytes) => decoder.decode(bytes),
  toBase64Url(bytes) {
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
  },
  decodeBase64Url(text) {
    // atob ignores unused trailing bits, as Buffer does.
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  },
};

/** Uses a native Buffer. */
export function nativeCodec(buffer: NativeBuffer): Codec {
  return {
    utf8: (text) => buffer.from(text, 'utf8'),
    fromUtf8: (bytes) => buffer.from(bytes).toString('utf8'),
    toBase64Url: (bytes) => buffer.from(bytes).toString('base64url'),
    decodeBase64Url: (text) => buffer.from(text, 'base64url'),
  };
}

const nativeBuffer = (globalThis as { Buffer?: NativeBuffer }).Buffer;
const codec = nativeBuffer ? nativeCodec(nativeBuffer) : portableCodec;

/** UTF-8 bytes of a string. */
export function utf8(text: string): Uint8Array {
  return codec.utf8(text);
}

/** A string from UTF-8 bytes. Invalid sequences become U+FFFD. */
export function fromUtf8(bytes: Uint8Array): string {
  return codec.fromUtf8(bytes);
}

/** Unpadded base64url, as used in every token segment. */
export function toBase64Url(bytes: Uint8Array): string {
  return codec.toBase64Url(bytes);
}

/**
 * Decodes base64url, padded or not. Throws a RangeError on characters outside the alphabet or a
 * length no encoder produces.
 */
export function fromBase64Url(text: string): Uint8Array {
  const unpadded = text.replace(/=+$/, '');
  if (!/^[A-Za-z0-9_-]*$/.test(unpadded) || unpadded.length % 4 === 1) {
    throw new RangeError('not base64url');
  }
  return codec.decodeBase64Url(unpadded);
}

/** Bytes from a base64url string, or a copy of the given bytes. */
export function bytesFrom(value: Uint8Array | string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(typeof value === 'string' ? fromBase64Url(value) : value);
}

/** `size` bytes from the runtime's cryptographic random source. */
export function randomBytes(size: number): Uint8Array<ArrayBuffer> {
  return globalThis.crypto.getRandomValues(new Uint8Array(size));
}
