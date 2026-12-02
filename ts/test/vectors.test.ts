import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  Countersign,
  CountersignError,
  Ed25519Signer,
  Ed25519Verifier,
  HmacKey,
  MemorySpentTokenStore,
  type ToolCall,
} from '../src/index.ts';

interface Vectors {
  keys: { hmac: { kid: string; secret: string }; ed25519: { kid: string; seed: string; publicKey: string } };
  canonical: { input: unknown; output: string }[];
  sign: {
    name: string;
    key: 'hmac' | 'ed25519';
    call: ToolCall;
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
    expect: { ok?: ToolCall; error?: string };
  }[];
}

const vectors = JSON.parse(
  readFileSync(new URL('../../spec/vectors.json', import.meta.url), 'utf8'),
) as Vectors;
const hmac = new HmacKey(vectors.keys.hmac);
const ed = new Ed25519Signer({ kid: vectors.keys.ed25519.kid, seed: vectors.keys.ed25519.seed });

describe('cross-language vectors', () => {
  it('derives the published Ed25519 public key from the seed', () => {
    expect(Buffer.from(ed.publicKey).toString('base64url')).toBe(vectors.keys.ed25519.publicKey);
  });

  it.each(vectors.canonical)('canonicalises $output', ({ input, output }) => {
    expect(canonicalJson(input)).toBe(output);
  });

  it.each(vectors.sign)('signs $name byte for byte', ({ key, call, iat, ttl, jti, audience, token }) => {
    const cs = new Countersign({
      signer: key === 'hmac' ? hmac : ed,
      store: new MemorySpentTokenStore(),
      now: () => iat,
      newTokenId: () => jti,
    });
    const options = audience === undefined ? { ttlSeconds: ttl } : { ttlSeconds: ttl, audience };
    expect(cs.preview(call, options).token).toBe(token);
  });

  it.each(vectors.verify)('verifies "$name"', async ({ token, now, audience, expect: expected }) => {
    const cs = new Countersign({
      signer: hmac,
      verifiers: [
        new Ed25519Verifier({ kid: vectors.keys.ed25519.kid, publicKey: vectors.keys.ed25519.publicKey }),
      ],
      store: new MemorySpentTokenStore(),
      now: () => now,
    });
    const outcome = await cs.confirm(token, audience === undefined ? {} : { audience }).then(
      (verified) => ({ ok: verified.call }),
      (error: unknown) => ({ error: error instanceof CountersignError ? error.code : String(error) }),
    );
    expect(outcome).toEqual(expected);
  });
});
