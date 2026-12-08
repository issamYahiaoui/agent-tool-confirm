# 0013. Random canonical JSON cases on every run

Status: accepted · 2026-12-08

## Context

A token verifies in the other language only if both packages serialise the call to the same
bytes. `spec/vectors.json` pins that for a handful of calls and 400 sampled doubles, so number
formatting is well covered, but strings, key order and nesting were covered by hand-picked
examples only. Those are where two serialisers drift apart: key order across the surrogate
range (UTF-16 order is not code point order), escapes of control characters and U+2028,
integer-like keys that JavaScript objects enumerate first, and the depth limit.

## Decision

A fast-check arbitrary in `ts/scripts/json-arbitrary.ts` generates the JSON values
`canonicalJson` accepts, biased toward those cases. It is used twice:

- Vitest checks properties in TypeScript: the output equals an independent reference
  serialiser, parses back to the input, and is a fixed point.
- `ts/scripts/gen-canonical-cases.ts` writes 10,000 values and their canonical bytes to
  `spec/generated/canonical-cases.json` with a fresh seed, and a pytest test requires the Python
  package to produce identical bytes for each. `make test`, `make stats` and the Python CI job
  generate the file first; under CI a missing file fails the test instead of skipping it.

The file is not committed. A new seed on every run explores new values over time, where a fixed
corpus would test the same 10,000 values forever and add over a megabyte to the repository. The
seed is printed and shown in a failure, and `CANONICAL_SEED` replays it.

## Consequences

- Python tests that run alone (`uv run pytest` without generating first) skip this check locally.
- A failure may show up on a run unrelated to the change that caused it. The seed makes it
  reproducible, and a value that fails belongs in `spec/vectors.json` as a fixed case.
- fast-check is a development dependency only; the runtime dependencies do not change.
