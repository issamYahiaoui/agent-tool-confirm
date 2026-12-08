// Random JSON values that canonicalJson accepts, for the property tests and the generated
// cross-language cases. Biased toward the inputs where two implementations tend to disagree:
// key order across the surrogate range, escapes, number formatting and nesting depth.
import fc from 'fast-check';
import type { JsonValue } from '../src/index.ts';

/** The deepest a leaf may sit; canonicalJson rejects anything deeper. */
export const MAX_DEPTH = 32;

const TRICKY_CHARS = [
  '"',
  '\\',
  '/',
  '\b',
  '\f',
  '\n',
  '\r',
  '\t',
  '\u0000',
  '\u001f',
  '\u007f',
  '\u0080',
  'é',
  ' ',
  ' ',
  '퟿',
  '',
  'ﬁ', // ﬁ: above the surrogates, so it sorts after astral characters in UTF-16
  '﻿',
  '￿',
  '\u{10000}',
  '\u{1f600}',
  '\u{10ffff}',
];

const string = fc.oneof(
  fc.string({ unit: 'binary', maxLength: 12 }),
  fc.string({ unit: 'grapheme', maxLength: 6 }),
  fc.string({ unit: fc.constantFrom(...TRICKY_CHARS), maxLength: 8 }),
);

const key = fc.oneof(
  string,
  fc.nat({ max: 1000 }).map(String), // integer-like keys, which JavaScript objects enumerate first
  fc.constantFrom('', '__proto__', 'constructor', 'toString', 'a', 'aa', 'ab', 'B'),
);

/** Every finite double canonicalJson accepts: fractions of any magnitude and safe integers. */
const number = fc.oneof(
  fc
    .double({ noNaN: true, noDefaultInfinity: true })
    .filter((n) => !Number.isInteger(n) || Number.isSafeInteger(n)),
  fc.maxSafeInteger(),
  fc.integer({ min: -1000, max: 1000 }),
  fc.constantFrom(-0, 0.1, 1e-7, 1e-6, 5e-324, 4503599627370495.5, 123456789.125, Number.EPSILON),
);

const leaf: fc.Arbitrary<JsonValue> = fc.oneof(fc.constant(null), fc.boolean(), number, string);

const { value: tree } = fc.letrec<{ value: JsonValue }>((tie) => ({
  value: fc.oneof(
    { depthSize: 'small', maxDepth: 6, depthIdentifier: 'json' },
    leaf,
    fc.array(tie('value'), { maxLength: 6, depthIdentifier: 'json' }),
    fc.dictionary(key, tie('value'), { maxKeys: 6, depthIdentifier: 'json' }),
  ),
}));

/** A value wrapped in arrays and one-key objects, up to the depth limit exactly. */
const deep: fc.Arbitrary<JsonValue> = fc
  .tuple(leaf, fc.array(fc.option(key, { nil: undefined }), { maxLength: MAX_DEPTH, size: 'max' }))
  .map(([inner, wrappers]) =>
    wrappers.reduce<JsonValue>((acc, k) => (k === undefined ? [acc] : { [k]: acc }), inner),
  );

/** Random JSON values that are valid tool-call arguments. */
export const jsonValue: fc.Arbitrary<JsonValue> = fc.oneof(
  { weight: 9, arbitrary: tree },
  { weight: 1, arbitrary: deep },
);
