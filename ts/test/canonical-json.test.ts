import { describe, expect, it } from 'vitest';
import { canonicalJson, InvalidToolCallError } from '../src/index.ts';

describe('canonicalJson', () => {
  it('sorts keys by UTF-16 code units and drops whitespace', () => {
    expect(canonicalJson({ b: 1, a: [true, null, 'x'], '\u{1F600}': 1, ﬁ: 2 })).toBe(
      '{"a":[true,null,"x"],"b":1,"\u{1F600}":1,"ﬁ":2}',
    );
  });

  it('writes numbers in ECMAScript form', () => {
    expect(canonicalJson([1.0, -0, 1.5, 1.5e-10, 1e-7, 123456789.125, 0.1, 9007199254740991])).toBe(
      '[1,0,1.5,1.5e-10,1e-7,123456789.125,0.1,9007199254740991]',
    );
  });

  it('escapes strings the same way JSON.stringify does', () => {
    expect(canonicalJson('quote " backslash \\ tab \t nul \u0000 é')).toBe(
      '"quote \\" backslash \\\\ tab \\t nul \\u0000 é"',
    );
  });

  it.each([
    ['NaN', Number.NaN],
    ['infinity', Number.POSITIVE_INFINITY],
    ['unsafe integer', 2 ** 53],
    ['lone surrogate', '\uD800'],
    ['date', new Date(0)],
    ['function', () => 1],
    ['bigint', 1n],
  ])('rejects %s', (_label, value) => {
    expect(() => canonicalJson(value)).toThrow(InvalidToolCallError);
  });

  it('rejects nesting deeper than 32 levels', () => {
    let deep: unknown = 1;
    for (let i = 0; i < 40; i += 1) deep = [deep];
    expect(() => canonicalJson(deep)).toThrow(/deeper/);
  });
});
