import { randomBytes as nodeRandomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  bytesFrom,
  fromBase64Url,
  nativeCodec,
  portableCodec,
  randomBytes,
  toBase64Url,
  type Codec,
} from '../src/domain/bytes.ts';

const codecs: [string, Codec][] = [
  ['portable', portableCodec],
  ['native Buffer', nativeCodec(Buffer)],
];

describe.each(codecs)('%s codec', (_, codec) => {
  it('encodes and decodes base64url exactly as Node does, at every length', () => {
    for (let length = 0; length <= 70; length += 1) {
      const bytes = nodeRandomBytes(length);
      const encoded = Buffer.from(bytes).toString('base64url');
      expect(codec.toBase64Url(bytes)).toBe(encoded);
      expect(Uint8Array.from(codec.decodeBase64Url(encoded))).toEqual(new Uint8Array(bytes));
    }
  });

  it('ignores unused trailing bits, as Buffer does', () => {
    expect(Uint8Array.from(codec.decodeBase64Url('QR'))).toEqual(Uint8Array.of(65));
  });

  it('round-trips UTF-8 and replaces invalid sequences with U+FFFD', () => {
    expect(codec.fromUtf8(codec.utf8('ﬁ 😀 é'))).toBe('ﬁ 😀 é');
    expect(codec.fromUtf8(Uint8Array.of(0x61, 0xff, 0x62))).toBe('a�b');
  });
});

describe('byte helpers', () => {
  it('accept padding and refuse what no encoder produces', () => {
    expect(Uint8Array.from(fromBase64Url('QQ=='))).toEqual(Uint8Array.of(65));
    expect(() => fromBase64Url('QQ+/')).toThrow(RangeError);
    expect(() => fromBase64Url('QUJDR')).toThrow(RangeError);
    expect(() => fromBase64Url('Q Q')).toThrow(RangeError);
  });

  it('encode as Node does', () => {
    expect(toBase64Url(Uint8Array.of(0xfb, 0xff))).toBe('-_8');
  });

  it('copy bytes or decode a string', () => {
    const source = Uint8Array.of(1, 2, 3);
    const copy = bytesFrom(source);
    source[0] = 9;
    expect(copy).toEqual(Uint8Array.of(1, 2, 3));
    expect(bytesFrom('AQID')).toEqual(Uint8Array.of(1, 2, 3));
  });

  it('draw random bytes of the requested size', () => {
    expect(randomBytes(16)).toHaveLength(16);
    expect(toBase64Url(randomBytes(16))).not.toBe(toBase64Url(randomBytes(16)));
  });
});
