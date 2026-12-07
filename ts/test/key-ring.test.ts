import { describe, expect, it } from 'vitest';
import {
  Countersign,
  Ed25519Signer,
  KeyRingError,
  MemorySpentTokenStore,
  UnknownKeyError,
  keyRingFromEnv,
  keyRingFromJson,
  parseKeyRing,
  webKeyRingFromEnv,
  webKeyRingFromJson,
} from '../src/index.ts';
import { DELETE_CALL, FakeClock, OTHER_SECRET, SECRET } from './helpers.ts';

const KEY_A = { kid: 'key-a', alg: 'HS256', secret: SECRET };
const KEY_B = { kid: 'key-b', alg: 'HS256', secret: OTHER_SECRET };

function ring(...entries: object[]): string {
  return JSON.stringify(entries);
}

function countersignFrom(json: string, store: MemorySpentTokenStore, clock: FakeClock): Countersign {
  return new Countersign({ ...keyRingFromJson(json), store, now: clock.now });
}

describe('key rotation from configuration', () => {
  it('signs with key B while accepting tokens from key A, then drops A', async () => {
    const store = new MemorySpentTokenStore();
    const clock = new FakeClock();

    // Before the rotation: only A, and it signs.
    const before = countersignFrom(ring({ ...KEY_A, active: true }), store, clock);
    const fromA = before.preview(DELETE_CALL);
    const alsoFromA = before.preview(DELETE_CALL);

    // During: B signs, A is still accepted.
    const during = countersignFrom(ring({ ...KEY_B, active: true }, KEY_A), store, clock);
    const fromB = during.preview(DELETE_CALL);
    expect(during.inspect(fromB.token).kid).toBe('key-b');
    expect((await during.confirm(fromA.token)).kid).toBe('key-a');

    // After: A is gone, its tokens are refused, B's still confirm.
    const after = countersignFrom(ring({ ...KEY_B, active: true }), store, clock);
    await expect(after.confirm(alsoFromA.token)).rejects.toBeInstanceOf(UnknownKeyError);
    expect((await after.confirm(fromB.token)).call).toEqual(DELETE_CALL);
  });

  it('rotates Web Crypto keys the same way', async () => {
    const store = new MemorySpentTokenStore();
    const clock = new FakeClock();
    const before = new Countersign({
      ...webKeyRingFromJson(ring({ ...KEY_A, active: true })),
      store,
      now: clock.now,
    });
    const fromA = await before.previewAsync(DELETE_CALL);
    const during = new Countersign({
      ...webKeyRingFromJson(ring({ ...KEY_B, active: true }, KEY_A)),
      store,
      now: clock.now,
    });
    expect((await during.previewAsync(DELETE_CALL)).token).toMatch(/^ctsg1\./);
    expect((await during.confirm(fromA.token)).kid).toBe('key-a');
  });

  it('verifies a Node-signed token with a Web Crypto ring built from the same JSON', async () => {
    const json = ring({ ...KEY_A, active: true });
    const clock = new FakeClock();
    const node = new Countersign({
      ...keyRingFromJson(json),
      store: new MemorySpentTokenStore(),
      now: clock.now,
    });
    const web = new Countersign({
      ...webKeyRingFromJson(json),
      store: new MemorySpentTokenStore(),
      now: clock.now,
    });
    expect((await web.confirm(node.preview(DELETE_CALL).token)).kid).toBe('key-a');
  });
});

describe('Ed25519 entries', () => {
  const seedKey = { kid: 'ed-1', alg: 'EdDSA', seed: SECRET };
  const publicKey = Buffer.from(new Ed25519Signer({ kid: 'ed-1', seed: SECRET }).publicKey).toString(
    'base64url',
  );

  it('signs with a seed and verifies with a public key elsewhere', async () => {
    const clock = new FakeClock();
    const signing = countersignFrom(ring({ ...seedKey, active: true }), new MemorySpentTokenStore(), clock);
    const token = signing.preview(DELETE_CALL).token;

    // A confirm-side ring that holds only the public key of ed-1 and its own HMAC key.
    const confirming = countersignFrom(
      ring({ ...KEY_B, active: true }, { kid: 'ed-1', alg: 'EdDSA', publicKey }),
      new MemorySpentTokenStore(),
      clock,
    );
    expect((await confirming.confirm(token)).kid).toBe('ed-1');
  });

  it('refuses an active key that only has a public key', () => {
    expect(() => parseKeyRing(ring({ kid: 'ed-1', alg: 'EdDSA', publicKey, active: true }))).toThrow(
      /cannot sign/,
    );
  });

  it('needs exactly one of seed and public key', () => {
    expect(() => parseKeyRing(ring({ ...seedKey, publicKey, active: true }))).toThrow(/exactly one of/);
    expect(() => parseKeyRing(ring({ kid: 'ed-1', alg: 'EdDSA', active: true }))).toThrow(/exactly one of/);
  });
});

describe('validation', () => {
  it.each([
    ['not JSON', '{nope', /not valid JSON/],
    ['an empty ring', '[]', /invalid key ring/],
    ['no active key', ring(KEY_A, KEY_B), /exactly one key must be active, found 0/],
    ['two active keys', ring({ ...KEY_A, active: true }, { ...KEY_B, active: true }), /found 2/],
    ['a duplicate key id', ring({ ...KEY_A, active: true }, { ...KEY_B, kid: 'key-a' }), /duplicate key id/],
    ['an unknown algorithm', ring({ ...KEY_A, alg: 'RS256', active: true }), /invalid key ring/],
    ['an unknown field', ring({ ...KEY_A, active: true, extra: 1 }), /invalid key ring/],
    ['padded base64', ring({ ...KEY_A, secret: `${SECRET}=`, active: true }), /base64url/],
  ])('refuses %s', (_name, json, message) => {
    expect(() => keyRingFromJson(json)).toThrow(KeyRingError);
    expect(() => keyRingFromJson(json)).toThrow(message);
  });

  it('names the key whose material is unusable', () => {
    const short = ring({ ...KEY_A, active: true }, { kid: 'short', alg: 'HS256', secret: 'c2hvcnQ' });
    expect(() => keyRingFromJson(short)).toThrow('key "short": HMAC secret must be at least 32 bytes');
    expect(() => webKeyRingFromJson(short)).toThrow('key "short"');
  });

  it('never puts key material in an error message', () => {
    const broken = [
      `[{"kid":"key-a","alg":"HS256","secret":"${SECRET}",}]`,
      ring({ ...KEY_A, active: true }, { ...KEY_B, kid: 'key-a' }),
      ring({ ...KEY_A, alg: 'RS256', active: true }),
      ring({ ...KEY_A, secret: `${SECRET}!`, active: true }),
    ];
    for (const json of broken) {
      let message = '';
      try {
        keyRingFromJson(json);
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).not.toBe('');
      expect(message).not.toContain(SECRET);
    }
  });
});

describe('loading from the environment', () => {
  const json = ring({ ...KEY_B, active: true }, KEY_A);

  it('reads COUNTERSIGN_KEYS by default', () => {
    const keys = keyRingFromEnv({ env: { COUNTERSIGN_KEYS: json } });
    expect(keys.signer.kid).toBe('key-b');
    expect(keys.verifiers.map((key) => key.kid)).toEqual(['key-a']);
  });

  it('reads another variable when named, from process.env by default', () => {
    process.env.TEST_COUNTERSIGN_RING = json;
    try {
      expect(keyRingFromEnv({ variable: 'TEST_COUNTERSIGN_RING' }).signer.kid).toBe('key-b');
    } finally {
      delete process.env.TEST_COUNTERSIGN_RING;
    }
  });

  it('reads a Worker env object', () => {
    expect(webKeyRingFromEnv({ COUNTERSIGN_KEYS: json }).signer.kid).toBe('key-b');
    expect(webKeyRingFromEnv({ RING: json }, 'RING').verifiers).toHaveLength(1);
  });

  it('says which variable is missing', () => {
    expect(() => keyRingFromEnv({ env: {} })).toThrow('environment variable COUNTERSIGN_KEYS is not set');
    expect(() => webKeyRingFromEnv({ RING: 42 }, 'RING')).toThrow('RING is not set');
  });
});
