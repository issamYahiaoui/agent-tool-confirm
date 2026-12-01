// Sign and verify time for the TypeScript package. Writes bench/results/ts.json.
// Rules (STANDARDS 4.13): warm-up, >= 30 measured runs, monotonic clock, raw samples committed.
import { execSync } from 'node:child_process';
import { cpus } from 'node:os';
import { writeFileSync } from 'node:fs';
import { Countersign, Ed25519Signer, HmacKey, MemorySpentTokenStore } from '../src/index.ts';

const WARMUP = 2_000;
const RUNS = 1_000;
const CALL = {
  name: 'payments.refund',
  arguments: { customerId: 'cus_1001', amountCents: 4999, currency: 'EUR', reason: 'duplicate charge' },
};

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? Number.NaN;
}

async function measure(fn: () => unknown): Promise<{ p50_us: number; p95_us: number; samples_us: number[] }> {
  for (let i = 0; i < WARMUP; i += 1) await fn();
  const samples: number[] = [];
  for (let i = 0; i < RUNS; i += 1) {
    const start = process.hrtime.bigint();
    await fn();
    samples.push(Number(process.hrtime.bigint() - start) / 1_000);
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    p50_us: round(percentile(sorted, 50)),
    p95_us: round(percentile(sorted, 95)),
    samples_us: samples.map(round),
  };
}

const results: Record<string, unknown> = {};
for (const [alg, signer] of [
  ['HS256', new HmacKey({ kid: 'bench', secret: Buffer.alloc(32, 9) })],
  ['EdDSA', new Ed25519Signer({ kid: 'bench', seed: Buffer.alloc(32, 9) })],
] as const) {
  const countersign = new Countersign({ signer, store: new MemorySpentTokenStore() });
  const token = countersign.preview(CALL).token;
  results[alg] = {
    token_bytes: Buffer.byteLength(token),
    sign: await measure(() => countersign.preview(CALL)),
    verify: await measure(() => countersign.inspect(token)),
    // preview + confirm against the in-memory store: the full round trip without I/O
    round_trip: await measure(async () => countersign.confirm(countersign.preview(CALL).token)),
  };
}

const commit = (() => {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
})();

writeFileSync(
  new URL('../../bench/results/ts.json', import.meta.url),
  `${JSON.stringify(
    {
      language: 'TypeScript',
      runtime: `Node ${process.version}`,
      machine: `${cpus()[0]?.model.trim() ?? 'unknown CPU'} (${cpus().length} vCPU)`,
      commit,
      date: new Date().toISOString().slice(0, 10),
      warmup: WARMUP,
      runs: RUNS,
      call: CALL,
      results,
    },
    null,
    1,
  )}\n`,
);
console.log('wrote bench/results/ts.json');
