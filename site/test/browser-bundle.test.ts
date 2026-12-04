// The playground runs the package's `web` entry point in the browser, with Web Crypto keys. This
// bundles it exactly as the page does and checks the shared cross-language vectors against it.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { beforeAll, describe, expect, it } from 'vitest';
import { browserBuildOptions } from '../playground/bundle.ts';

type Core = typeof import('agent-tool-confirm/web');

interface Vectors {
  keys: { hmac: { kid: string; secret: string }; ed25519: { kid: string; publicKey: string; seed: string } };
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
let core: Core;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'countersign-browser-'));
  const entry = join(dir, 'entry.ts');
  writeFileSync(entry, "export * from 'agent-tool-confirm/web';\n");
  const outfile = join(dir, 'core.js');
  await build(browserBuildOptions(entry, outfile));
  const bundled = readFileSync(outfile, 'utf8');
  expect(bundled).not.toMatch(/["']node:|\bBuffer\b/);
  core = (await import(pathToFileURL(outfile).href)) as Core;
});

describe('browser bundle against the shared vectors', () => {
  it.each(vectors.canonical)('canonicalises $output', ({ input, output }) => {
    expect(core.canonicalJson(input as never)).toBe(output);
  });

  it.each(vectors.sign)('signs $name byte for byte', async (v) => {
    const cs = new core.Countersign({
      signer:
        v.key === 'hmac'
          ? new core.WebCryptoHmacKey(vectors.keys.hmac)
          : new core.WebCryptoEd25519Signer({
              kid: vectors.keys.ed25519.kid,
              seed: vectors.keys.ed25519.seed,
            }),
      store: new core.MemorySpentTokenStore(),
      now: () => v.iat,
      newTokenId: () => v.jti,
    });
    const options =
      v.audience === undefined ? { ttlSeconds: v.ttl } : { ttlSeconds: v.ttl, audience: v.audience };
    expect((await cs.previewAsync(v.call, options)).token).toBe(v.token);
  });

  it.each(vectors.verify)('verifies "$name"', async (v) => {
    const cs = new core.Countersign({
      signer: new core.WebCryptoHmacKey(vectors.keys.hmac),
      verifiers: [
        new core.WebCryptoEd25519Verifier({
          kid: vectors.keys.ed25519.kid,
          publicKey: vectors.keys.ed25519.publicKey,
        }),
      ],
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
      signer: new core.WebCryptoHmacKey({ kid: 'k', secret: new Uint8Array(32).fill(7) }),
      store: new core.MemorySpentTokenStore(),
    });
    const { token } = await cs.previewAsync({ name: 'drop_table', arguments: { table: 'invoices' } });
    await expect(cs.confirm(token)).resolves.toMatchObject({ call: { name: 'drop_table' } });
    await expect(cs.confirm(token)).rejects.toMatchObject({ code: 'spent' });
  });
});
