// Writes spec/generated/canonical-cases.json: random JSON values and the canonical bytes the
// TypeScript package produces for them. The Python suite reads the file and must produce the
// same bytes for every value. The file is not committed; each run draws new values.
//
// Run: pnpm --filter agent-tool-confirm canonical-cases
// Env: CANONICAL_CASES (default 10000) and CANONICAL_SEED (default: random, printed).
import { mkdirSync, writeFileSync } from 'node:fs';
import fc from 'fast-check';
import { canonicalJson } from '../src/index.ts';
import { jsonValue } from './json-arbitrary.ts';

const OUT = new URL('../../spec/generated/canonical-cases.json', import.meta.url);

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new Error(`${name} must be an integer, got ${raw}`);
  return value;
}

const count = intFromEnv('CANONICAL_CASES', 10_000);
const seed = intFromEnv('CANONICAL_SEED', Math.floor(Math.random() * 2 ** 31));

const cases = fc.sample(jsonValue, { numRuns: count, seed }).map((input, index) => {
  const output = canonicalJson(input);
  // The file carries inputs through JSON.stringify; that must not change what gets signed.
  const reread: unknown = JSON.parse(JSON.stringify(input));
  if (canonicalJson(reread) !== output) {
    throw new Error(`case ${index} (seed ${seed}) changes when written as JSON`);
  }
  return { input, output };
});

mkdirSync(new URL('.', OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ seed, count, cases }));
console.log(`wrote ${count} canonical JSON cases with seed ${seed}`);
