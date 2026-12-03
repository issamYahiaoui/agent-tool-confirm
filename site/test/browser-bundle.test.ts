// The playground runs the core through browser shims for node:crypto and Buffer. This bundles the
// package exactly as the page does and checks the shared cross-language vectors against it.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { beforeAll, describe, expect, it } from 'vitest';
import { browserBuildOptions } from '../playground/bundle.ts';

type Core = typeof import('agent-tool-confirm');

interface Vectors {
  keys: { hmac: { kid: string; secret: string } };
  canonical: { input: unknown; output: string }[];
  sign: {
    name: string;
    key: string;
    call: never;
    iat: number;
    ttl: number;
    jti: string;
    audience?: string;
    token: string;
  }[];
  verify: {
    name: string;
    token: string;
    now: number;
    audience?: string;
    expect: { ok?: unknown; error?: string };
  }[];
}

const vectors = JSON.parse(
  readFileSync(new URL('../../spec/vectors.json', import.meta.url), 'utf8'),
) as Vectors;
// The browser build signs with HMAC only; Ed25519 vectors stay with the Node and Python suites.
const isEd25519 = (token: string) => decodeHeader(token).includes('"EdDSA"');
let core: Core;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'countersign-browser-'));
  const entry = join(dir, 'entry.ts');
  writeFileSync(entry, "export * from 'agent-tool-confirm';\n");
  const outfile = join(dir, 'core.js');
  await build(browserBuildOptions(entry, outfile));
  const bundled = readFileSync(outfile, 'utf8');
  expect(bundled).not.toMatch(/from\s*["']node:/);
  core = (await import(pathToFileURL(outfile).href)) as Core;
});

describe('browser bundle against the shared vectors', () => {
  it.each(vectors.canonical)('canonicalises $output', ({ input, output }) => {
    expect(core.canonicalJson(input as never)).toBe(output);
  });

  it.each(vectors.sign.filter((v) => v.key === 'hmac'))('signs $name byte for byte', (v) => {
    const cs = new core.Countersign({
      signer: new core.HmacKey(vectors.keys.hmac),
      store: new core.MemorySpentTokenStore(),
      now: () => v.iat,
      newTokenId: () => v.jti,
    });
    const options =
      v.audience === undefined ? { ttlSeconds: v.ttl } : { ttlSeconds: v.ttl, audience: v.audience };
    expect(cs.preview(v.call, options).token).toBe(v.token);
  });

  it.each(vectors.verify.filter((v) => !isEd25519(v.token)))('verifies "$name"', async (v) => {
    const cs = new core.Countersign({
      signer: new core.HmacKey(vectors.keys.hmac),
      store: new core.MemorySpentTokenStore(),
      now: () => v.now,
    });
    const outcome = await cs.confirm(v.token, v.audience === undefined ? {} : { audience: v.audience }).then(
      (verified) => ({ ok: verified.call }),
      (error: unknown) => ({ error: error instanceof core.CountersignError ? error.code : String(error) }),
    );
    expect(outcome).toEqual(v.expect);
  });

  it('refuses a replayed token', async () => {
    const cs = new core.Countersign({
      signer: new core.HmacKey({ kid: 'k', secret: new Uint8Array(32).fill(7) }),
      store: new core.MemorySpentTokenStore(),
    });
    const { token } = cs.preview({ name: 'drop_table', arguments: { table: 'invoices' } });
    await expect(cs.confirm(token)).resolves.toMatchObject({ call: { name: 'drop_table' } });
    await expect(cs.confirm(token)).rejects.toMatchObject({ code: 'spent' });
  });

  it('says plainly that Ed25519 is not in the browser build', () => {
    expect(() => new core.Ed25519Signer({ kid: 'e', seed: new Uint8Array(32) })).toThrow(
      /not part of the playground build/,
    );
  });
});

function decodeHeader(token: string): string {
  const body = token.split('.')[1] ?? '';
  try {
    return Buffer.from(body, 'base64url').toString('utf8');
  } catch {
    return '';
  }
}
