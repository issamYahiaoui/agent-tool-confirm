// Runs the shared vectors inside workerd, the runtime behind Cloudflare Workers, through
// Miniflare. The Worker is bundled from the `web` entry point alone, so this also proves that
// nothing it reaches needs Node's built-ins or Buffer.
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { VectorResult, Vectors } from './workers/web-vectors.ts';

const vectors = JSON.parse(
  readFileSync(new URL('../../spec/vectors.json', import.meta.url), 'utf8'),
) as Vectors;
const WORKER = new URL('./workers/worker.ts', import.meta.url).pathname;
let mf: Miniflare | undefined;
let body: { runtime: string; results: VectorResult[] };

beforeAll(async () => {
  const bundle = await build({
    entryPoints: [WORKER],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    logLevel: 'silent',
  });
  const script = bundle.outputFiles[0]?.text ?? '';
  expect(script).not.toMatch(/\bBuffer\b|["']node:/);
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script, compatibilityDate: '2026-11-01' }));
  const response = await mf.dispatchFetch('http://localhost/');
  body = (await response.json()) as typeof body;
}, 60_000);

afterAll(async () => {
  await mf?.dispose();
});

describe('Web Crypto keys against the shared vectors in workerd', () => {
  it('runs in the Workers runtime', () => {
    expect(body.runtime).toBe('Cloudflare-Workers');
  });

  it('passes every vector', () => {
    const failures = body.results.filter((r) => JSON.stringify(r.actual) !== JSON.stringify(r.expected));
    expect(failures).toEqual([]);
    expect(body.results.filter((r) => r.group === 'sign').map((r) => r.name)).toContain('ed25519/simple');
    const count = 1 + vectors.canonical.length + vectors.sign.length + vectors.verify.length;
    expect(body.results).toHaveLength(count);
  });
});
