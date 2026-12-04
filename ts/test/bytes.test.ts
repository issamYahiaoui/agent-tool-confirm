import { randomBytes as nodeRandomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { bytesFrom, fromBase64Url, fromUtf8, randomBytes, toBase64Url, utf8 } from '../src/domain/bytes.ts';

describe('portable byte helpers', () => {
  it('encode and decode base64url exactly as Node does, at every length', () => {
    for (let length = 0; length <= 70; length += 1) {
      const bytes = nodeRandomBytes(length);
      const encoded = Buffer.from(bytes).toString('base64url');
      expect(toBase64Url(bytes)).toBe(encoded);
      expect(fromBase64Url(encoded)).toEqual(new Uint8Array(bytes));
    }
  });

  it('accept padding and refuse what no encoder produces', () => {
    expect(fromBase64Url('QQ==')).toEqual(Uint8Array.of(65));
    expect(() => fromBase64Url('QQ+/')).toThrow(RangeError);
    expect(() => fromBase64Url('QUJDR')).toThrow(RangeError);
    expect(() => fromBase64Url('Q Q')).toThrow(RangeError);
  });

  it('round-trip UTF-8 and replace invalid sequences as Buffer does', () => {
    expect(fromUtf8(utf8('ﬁ 😀 é'))).toBe('ﬁ 😀 é');
    const invalid = Uint8Array.of(0x61, 0xff, 0x62);
    expect(fromUtf8(invalid)).toBe(Buffer.from(invalid).toString('utf8'));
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
