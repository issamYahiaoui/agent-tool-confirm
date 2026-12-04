import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  Countersign,
  Ed25519Signer,
  HmacKey,
  MemorySpentTokenStore,
  WebCryptoEd25519Signer,
  WebCryptoEd25519Verifier,
  WebCryptoHmacKey,
} from '../src/index.ts';
import { runVectors, type Vectors } from './workers/web-vectors.ts';

const vectors = JSON.parse(
  readFileSync(new URL('../../spec/vectors.json', import.meta.url), 'utf8'),
) as Vectors;
const secret = new Uint8Array(32).fill(7);
const seed = new Uint8Array(32).fill(9);
const call = { name: 'drop_table', arguments: { table: 'invoices' } };

describe('Web Crypto keys against the shared vectors under Node', async () => {
  const results = await runVectors(vectors);

  it('covers every vector', () => {
    const count = 1 + vectors.canonical.length + vectors.sign.length + vectors.verify.length;
    expect(results).toHaveLength(count);
  });

  it.each(results)('$group: $name', ({ expected, actual }) => {
    expect(actual).toEqual(expected);
  });
});

describe('Web Crypto keys', () => {
  it('produce the same tokens as the node:crypto keys', async () => {
    const fixed = { now: () => 1_700_000_000, newTokenId: () => 'AAAAAAAAAAAAAAAAAAAAAA' };
    const store = new MemorySpentTokenStore();
    for (const [sync, web] of [
      [new HmacKey({ kid: 'h', secret }), new WebCryptoHmacKey({ kid: 'h', secret })],
      [new Ed25519Signer({ kid: 'e', seed }), new WebCryptoEd25519Signer({ kid: 'e', seed })],
    ] as const) {
      const expected = new Countersign({ signer: sync, store, ...fixed }).preview(call).token;
      const actual = (await new Countersign({ signer: web, store, ...fixed }).previewAsync(call)).token;
      expect(actual).toBe(expected);
    }
  });

  it('derive the same Ed25519 public key as node:crypto', async () => {
    const web = new WebCryptoEd25519Signer({ kid: 'e', seed });
    expect(await web.publicKey()).toEqual(new Ed25519Signer({ kid: 'e', seed }).publicKey);
  });

  it('refuse tampered arguments, a replay, an expired token and a wrong key', async () => {
    let now = 1_700_000_000;
    const cs = new Countersign({
      signer: new WebCryptoHmacKey({ kid: 'h', secret }),
      store: new MemorySpentTokenStore(),
      now: () => now,
    });
    const { token } = await cs.previewAsync(call, { ttlSeconds: 60 });
    const [prefix, body, sig] = token.split('.') as [string, string, string];
    const payload = JSON.parse(atob(body.replace(/-/g, '+').replace(/_/g, '/'))) as { call: typeof call };
    payload.call.arguments.table = 'customers';
    const changed = btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await expect(cs.confirm(`${prefix}.${changed}.${sig}`)).rejects.toMatchObject({ code: 'bad_signature' });

    const stranger = new Countersign({
      signer: new WebCryptoHmacKey({ kid: 'h', secret: new Uint8Array(32).fill(8) }),
      store: new MemorySpentTokenStore(),
      now: () => now,
    });
    await expect(stranger.confirm(token)).rejects.toMatchObject({ code: 'bad_signature' });

    await expect(cs.confirm(token)).resolves.toMatchObject({ call });
    await expect(cs.confirm(token)).rejects.toMatchObject({ code: 'spent' });

    const late = await cs.previewAsync(call, { ttlSeconds: 60 });
    now += 61;
    await expect(cs.inspectAsync(late.token)).rejects.toMatchObject({ code: 'expired' });
  });

  it('verify Ed25519 tokens with the public key only', async () => {
    const signer = new WebCryptoEd25519Signer({ kid: 'e', seed });
    const minted = await new Countersign({ signer, store: new MemorySpentTokenStore() }).previewAsync(call);
    const confirmer = new Countersign({
      signer: new WebCryptoHmacKey({ kid: 'h', secret }),
      verifiers: [new WebCryptoEd25519Verifier({ kid: 'e', publicKey: await signer.publicKey() })],
      store: new MemorySpentTokenStore(),
    });
    await expect(confirmer.confirm(minted.token)).resolves.toMatchObject({ call, kid: 'e' });
  });

  it('mix with node:crypto keys during a rotation', async () => {
    const old = new HmacKey({ kid: 'old', secret });
    const oldToken = new Countersign({ signer: old, store: new MemorySpentTokenStore() }).preview(call).token;
    const cs = new Countersign({
      signer: new WebCryptoEd25519Signer({ kid: 'new', seed }),
      verifiers: [old],
      store: new MemorySpentTokenStore(),
    });
    await expect(cs.confirm(oldToken)).resolves.toMatchObject({ kid: 'old' });
    const fresh = await cs.previewAsync(call);
    await expect(cs.confirm(fresh.token)).resolves.toMatchObject({ kid: 'new' });
  });

  it('point the sync methods at their async versions', async () => {
    const cs = new Countersign({
      signer: new WebCryptoHmacKey({ kid: 'h', secret }),
      store: new MemorySpentTokenStore(),
    });
    expect(() => cs.preview(call)).toThrow(/signs asynchronously; use previewAsync/);
    const { token } = await cs.previewAsync(call);
    expect(() => cs.inspect(token)).toThrow(/verifies asynchronously; use inspectAsync/);
    await expect(cs.inspectAsync(token)).resolves.toMatchObject({ call });
  });

  it('give sync keys the async path too', async () => {
    const cs = new Countersign({
      signer: new HmacKey({ kid: 'h', secret }),
      store: new MemorySpentTokenStore(),
    });
    const { token } = await cs.previewAsync(call);
    expect(cs.inspect(token).call).toEqual(call);
  });

  it('check key sizes up front', () => {
    expect(() => new WebCryptoHmacKey({ kid: 'h', secret: new Uint8Array(31) })).toThrow(/at least 32 bytes/);
    expect(() => new WebCryptoEd25519Signer({ kid: 'e', seed: new Uint8Array(31) })).toThrow(/32 bytes/);
    expect(() => new WebCryptoEd25519Verifier({ kid: 'e', publicKey: 'AAAA' })).toThrow(/32 bytes/);
    expect(() => new WebCryptoHmacKey({ kid: 'h', secret: 'not base64url!' })).toThrow(/base64url/);
  });

  it('reject signatures of the wrong length without calling Web Crypto', async () => {
    const key = new WebCryptoHmacKey({ kid: 'h', secret });
    await expect(key.verify(new Uint8Array(1), new Uint8Array(31))).resolves.toBe(false);
    const verifier = new WebCryptoEd25519Verifier({ kid: 'e', publicKey: new Uint8Array(32) });
    await expect(verifier.verify(new Uint8Array(1), new Uint8Array(63))).resolves.toBe(false);
  });
});
