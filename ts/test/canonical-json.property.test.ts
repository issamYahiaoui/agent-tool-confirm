import { deepStrictEqual } from 'node:assert/strict';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../src/index.ts';
import { jsonValue } from '../scripts/json-arbitrary.ts';

/** Independent reference: JSON.stringify for scalars, keys sorted by UTF-16 code units. */
function reference(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(reference).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${reference(record[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Plain objects, and 0 for -0: the only differences a JSON round trip may make. */
function normalise(value: unknown): unknown {
  if (Object.is(value, -0)) return 0;
  if (Array.isArray(value)) return value.map(normalise);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalise(v)]));
  }
  return value;
}

const runs = { numRuns: 2_000 };

describe('canonicalJson on generated values', () => {
  it('matches the reference serialiser', () => {
    fc.assert(
      fc.property(jsonValue, (value) => {
        expect(canonicalJson(value)).toBe(reference(value));
      }),
      runs,
    );
  });

  it('is valid JSON that parses back to the same value', () => {
    fc.assert(
      fc.property(jsonValue, (value) => {
        // node:assert, because Vitest's equality reads an own "constructor" key as the class
        deepStrictEqual(normalise(JSON.parse(canonicalJson(value))), normalise(value));
      }),
      runs,
    );
  });

  it('is a fixed point: canonicalising its own output changes nothing', () => {
    fc.assert(
      fc.property(jsonValue, (value) => {
        const once = canonicalJson(value);
        expect(canonicalJson(JSON.parse(once))).toBe(once);
      }),
      runs,
    );
  });
});
