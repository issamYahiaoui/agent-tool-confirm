// Runs the shared cross-language vectors through the Web Crypto keys and the async path. It uses
// nothing but the `web` entry point, so the same code runs under Node and inside workerd.
import {
  canonicalJson,
  Countersign,
  CountersignError,
  MemorySpentTokenStore,
  WebCryptoEd25519Signer,
  WebCryptoEd25519Verifier,
  WebCryptoHmacKey,
  type ToolCall,
} from '../../src/web.ts';

export interface Vectors {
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

/** One vector's result: what was expected and what this runtime produced. */
export interface VectorResult {
  readonly group: 'key' | 'canonical' | 'sign' | 'verify';
  readonly name: string;
  readonly expected: unknown;
  readonly actual: unknown;
}

export async function runVectors(vectors: Vectors): Promise<VectorResult[]> {
  const hmac = new WebCryptoHmacKey(vectors.keys.hmac);
  const ed = new WebCryptoEd25519Signer({ kid: vectors.keys.ed25519.kid, seed: vectors.keys.ed25519.seed });
  const results: VectorResult[] = [
    {
      group: 'key',
      name: 'Ed25519 public key from the seed',
      expected: vectors.keys.ed25519.publicKey,
      actual: toBase64Url(await ed.publicKey()),
    },
  ];

  for (const { input, output } of vectors.canonical) {
    results.push({
      group: 'canonical',
      name: output,
      expected: output,
      actual: canonicalJson(input),
    });
  }

  for (const v of vectors.sign) {
    const cs = new Countersign({
      signer: v.key === 'hmac' ? hmac : ed,
      store: new MemorySpentTokenStore(),
      now: () => v.iat,
      newTokenId: () => v.jti,
    });
    const options =
      v.audience === undefined ? { ttlSeconds: v.ttl } : { ttlSeconds: v.ttl, audience: v.audience };
    const preview = await cs.previewAsync(v.call, options);
    results.push({ group: 'sign', name: v.name, expected: v.token, actual: preview.token });
  }

  for (const v of vectors.verify) {
    const cs = new Countersign({
      signer: hmac,
      verifiers: [
        new WebCryptoEd25519Verifier({
          kid: vectors.keys.ed25519.kid,
          publicKey: vectors.keys.ed25519.publicKey,
        }),
      ],
      store: new MemorySpentTokenStore(),
      now: () => v.now,
    });
    const actual = await cs.confirm(v.token, v.audience === undefined ? {} : { audience: v.audience }).then(
      (verified) => ({ ok: verified.call }),
      (error: unknown) => ({ error: error instanceof CountersignError ? error.code : String(error) }),
    );
    results.push({ group: 'verify', name: v.name, expected: v.expect, actual });
  }
  return results;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
