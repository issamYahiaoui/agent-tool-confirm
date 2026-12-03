// The slice of Node's Buffer that the agent-tool-confirm core uses, for the browser build of the
// playground. esbuild injects it wherever the core reads the global `Buffer`.
type Encoding = 'ascii' | 'utf8' | 'base64url' | 'hex';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Bytes with Node's `toString(encoding)`. */
export class Bytes extends Uint8Array {
  override toString(encoding: Encoding = 'utf8'): string {
    switch (encoding) {
      case 'ascii':
      case 'utf8':
        return decoder.decode(this);
      case 'hex':
        return Array.from(this, (byte) => byte.toString(16).padStart(2, '0')).join('');
      case 'base64url':
        return btoa(Array.from(this, (byte) => String.fromCharCode(byte)).join(''))
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/, '');
    }
  }
}

function fromBase64Url(text: string): Bytes {
  const base64 = text
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .replace(/[^A-Za-z0-9+/]/g, '');
  const padded = base64.length % 4 === 1 ? base64.slice(0, -1) : base64;
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  return new Bytes(Array.from(binary, (char) => char.charCodeAt(0)));
}

export const Buffer = {
  from(value: string | ArrayLike<number>, encoding: Encoding = 'utf8'): Bytes {
    if (typeof value !== 'string') return new Bytes(Array.from(value));
    switch (encoding) {
      case 'ascii':
      case 'utf8':
        return new Bytes(encoder.encode(value));
      case 'hex':
        return new Bytes((value.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
      case 'base64url':
        return fromBase64Url(value);
    }
  },

  concat(parts: readonly Uint8Array[]): Bytes {
    const out = new Bytes(parts.reduce((total, part) => total + part.byteLength, 0));
    let offset = 0;
    for (const part of parts) {
      out.set(part, offset);
      offset += part.byteLength;
    }
    return out;
  },
};
