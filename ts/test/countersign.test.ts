import { describe, expect, it } from 'vitest';
import {
  AudienceMismatchError,
  BadSignatureError,
  Countersign,
  Ed25519Signer,
  Ed25519Verifier,
  HmacKey,
  InvalidToolCallError,
  MalformedTokenError,
  MemorySpentTokenStore,
  TokenExpiredError,
  TokenSpentError,
  ToolMismatchError,
  UnknownKeyError,
  decodeToken,
} from '../src/index.ts';
import { DELETE_CALL, OTHER_SECRET, SECRET, makeCountersign } from './helpers.ts';

/** Re-encodes the payload segment with altered content but keeps the old signature. */
function tamper(token: string, edit: (payload: Record<string, unknown>) => void): string {
  const [prefix, body, sig] = token.split('.') as [string, string, string];
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<string, unknown>;
  edit(payload);
  return `${prefix}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${sig}`;
}

describe('preview then confirm', () => {
  it('returns the exact call that was previewed, once', async () => {
    const { countersign } = makeCountersign();
    const preview = countersign.preview(DELETE_CALL);
    expect(preview.token.startsWith('ctsg1.')).toBe(true);
    expect(preview.expiresAt - preview.issuedAt).toBe(300);

    const confirmed = await countersign.confirm(preview.token);
    expect(confirmed.call).toEqual(DELETE_CALL);
    expect(confirmed.jti).toBe(preview.jti);
  });

  it('rejects tampered arguments', async () => {
    const { countersign } = makeCountersign();
    const { token } = countersign.preview(DELETE_CALL);
    const forged = tamper(token, (p) => {
      (p['call'] as { arguments: Record<string, unknown> }).arguments['customerId'] = 'cus_1';
    });
    await expect(countersign.confirm(forged)).rejects.toBeInstanceOf(BadSignatureError);
    // The original is still unspent and confirmable.
    await expect(countersign.confirm(token)).resolves.toMatchObject({ call: DELETE_CALL });
  });

  it('rejects a token whose expiry was pushed out', async () => {
    const { countersign } = makeCountersign();
    const forged = tamper(countersign.preview(DELETE_CALL).token, (p) => {
      p['exp'] = 9_999_999_999;
    });
    await expect(countersign.confirm(forged)).rejects.toBeInstanceOf(BadSignatureError);
  });

  it('rejects an expired token', async () => {
    const { countersign, clock } = makeCountersign();
    const { token } = countersign.preview(DELETE_CALL, { ttlSeconds: 60 });
    clock.advance(60);
    expect(countersign.inspect(token)).toMatchObject({ call: DELETE_CALL });
    clock.advance(1);
    await expect(countersign.confirm(token)).rejects.toBeInstanceOf(TokenExpiredError);
  });

  it('honours the configured leeway', async () => {
    const { countersign, clock } = makeCountersign({ leewaySeconds: 5 });
    const { token } = countersign.preview(DELETE_CALL, { ttlSeconds: 10 });
    clock.advance(15);
    await expect(countersign.confirm(token)).resolves.toBeDefined();
  });

  it('rejects a replayed token', async () => {
    const { countersign } = makeCountersign();
    const { token } = countersign.preview(DELETE_CALL);
    await countersign.confirm(token);
    await expect(countersign.confirm(token)).rejects.toBeInstanceOf(TokenSpentError);
  });

  it('lets exactly one of many concurrent confirmations through', async () => {
    const { countersign } = makeCountersign();
    const { token } = countersign.preview(DELETE_CALL);
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => countersign.confirm(token)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('cannot confirm a token after it was rejected', async () => {
    const { countersign } = makeCountersign();
    const { token } = countersign.preview(DELETE_CALL);
    await expect(countersign.reject(token)).resolves.toMatchObject({ call: DELETE_CALL });
    await expect(countersign.confirm(token)).rejects.toBeInstanceOf(TokenSpentError);
  });

  it('refuses a token for another tool without spending it', async () => {
    const { countersign } = makeCountersign();
    const { token } = countersign.preview(DELETE_CALL);
    await expect(countersign.confirm(token, { tool: 'refund' })).rejects.toBeInstanceOf(ToolMismatchError);
    await expect(countersign.confirm(token, { tool: 'delete_customer' })).resolves.toBeDefined();
  });
});

describe('keys', () => {
  it('rejects a token signed with the wrong secret under the same key id', async () => {
    const issuer = makeCountersign().countersign;
    const { countersign } = makeCountersign({ signer: new HmacKey({ kid: 'k1', secret: OTHER_SECRET }) });
    await expect(countersign.confirm(issuer.preview(DELETE_CALL).token)).rejects.toBeInstanceOf(
      BadSignatureError,
    );
  });

  it('rejects a token signed with a key id it does not hold', async () => {
    const issuer = makeCountersign({ signer: new HmacKey({ kid: 'old', secret: OTHER_SECRET }) }).countersign;
    const { countersign } = makeCountersign();
    await expect(countersign.confirm(issuer.preview(DELETE_CALL).token)).rejects.toBeInstanceOf(
      UnknownKeyError,
    );
  });

  it('accepts tokens from a retired key listed as a verifier', async () => {
    const old = new HmacKey({ kid: 'old', secret: OTHER_SECRET });
    const issuer = makeCountersign({ signer: old }).countersign;
    const { countersign } = makeCountersign({ verifiers: [old] });
    await expect(countersign.confirm(issuer.preview(DELETE_CALL).token)).resolves.toBeDefined();
  });

  it('refuses an algorithm that does not match the key (alg confusion)', async () => {
    const { countersign } = makeCountersign();
    const forged = tamper(countersign.preview(DELETE_CALL).token, (p) => {
      p['alg'] = 'EdDSA';
    });
    await expect(countersign.confirm(forged)).rejects.toBeInstanceOf(UnknownKeyError);
  });

  it('signs with Ed25519 and verifies with only the public key', async () => {
    const signer = new Ed25519Signer({ kid: 'ed1', seed: Buffer.alloc(32, 7) });
    const issuer = makeCountersign({ signer }).countersign;
    const verifierOnly = new Countersign({
      signer: new HmacKey({ kid: 'unused', secret: SECRET }),
      verifiers: [new Ed25519Verifier({ kid: 'ed1', publicKey: signer.publicKey })],
      store: new MemorySpentTokenStore(),
      now: () => 1_767_225_600,
    });
    const { token } = issuer.preview(DELETE_CALL);
    expect(decodeToken(token).payload.alg).toBe('EdDSA');
    await expect(verifierOnly.confirm(token)).resolves.toMatchObject({ call: DELETE_CALL });
  });

  it('rejects short HMAC secrets and duplicate key ids', () => {
    expect(() => new HmacKey({ kid: 'k', secret: Buffer.alloc(16) })).toThrow(RangeError);
    expect(() => makeCountersign({ verifiers: [new HmacKey({ kid: 'k1', secret: OTHER_SECRET })] })).toThrow(
      /duplicate/,
    );
  });
});

describe('input validation', () => {
  it.each([
    ['not a token', 'hello'],
    ['wrong prefix', 'jwt1.e30.AA'],
    ['bad base64', 'ctsg1.%%%.AAAA'],
    ['non-JSON payload', `ctsg1.${Buffer.from('nope').toString('base64url')}.AAAA`],
    ['wrong payload shape', `ctsg1.${Buffer.from('{"v":2}').toString('base64url')}.AAAA`],
    ['too long', `ctsg1.${'A'.repeat(70_000)}.AAAA`],
  ])('rejects %s as malformed', (_label, token) => {
    const { countersign } = makeCountersign();
    expect(() => countersign.inspect(token)).toThrow(MalformedTokenError);
  });

  it.each([
    ['empty name', { name: '', arguments: {} }],
    ['name with spaces', { name: 'drop table', arguments: {} }],
    ['non-JSON argument', { name: 'x', arguments: { when: new Date() } }],
    ['unsafe integer', { name: 'x', arguments: { id: 2 ** 60 } }],
  ])('refuses to preview a call with %s', (_label, call) => {
    const { countersign } = makeCountersign();
    expect(() => countersign.preview(call as never)).toThrow(InvalidToolCallError);
  });

  it('bounds the TTL', () => {
    const { countersign } = makeCountersign();
    expect(() => countersign.preview(DELETE_CALL, { ttlSeconds: 0 })).toThrow();
    expect(() => countersign.preview(DELETE_CALL, { ttlSeconds: 86_401 })).toThrow();
  });
});

describe('audience binding', () => {
  const ALICE = 'user:alice';

  it('lets only the bound approver confirm, and reports who it is bound to', async () => {
    const { countersign } = makeCountersign();
    const preview = countersign.preview(DELETE_CALL, { audience: ALICE });
    expect(preview.audience).toBe(ALICE);
    expect(decodeToken(preview.token).payload.aud).toBe(ALICE);
    const verified = await countersign.confirm(preview.token, { audience: ALICE });
    expect(verified).toMatchObject({ call: DELETE_CALL, audience: ALICE });
  });

  it('refuses a missing or different approver without spending the token', async () => {
    const { countersign, store } = makeCountersign();
    const { token } = countersign.preview(DELETE_CALL, { audience: ALICE });
    await expect(countersign.confirm(token)).rejects.toBeInstanceOf(AudienceMismatchError);
    await expect(countersign.confirm(token, { audience: 'user:mallory' })).rejects.toMatchObject({
      code: 'wrong_audience',
    });
    await expect(countersign.reject(token, { audience: 'user:mallory' })).rejects.toMatchObject({
      code: 'wrong_audience',
    });
    expect(store.size).toBe(0);
    await expect(countersign.confirm(token, { audience: ALICE })).resolves.toMatchObject({ audience: ALICE });
  });

  it('cannot be moved to another approver by editing the payload', async () => {
    const { countersign } = makeCountersign();
    const { token } = countersign.preview(DELETE_CALL, { audience: ALICE });
    const moved = tamper(token, (payload) => {
      payload['aud'] = 'user:mallory';
    });
    await expect(countersign.confirm(moved, { audience: 'user:mallory' })).rejects.toBeInstanceOf(
      BadSignatureError,
    );
  });

  it('leaves unbound tokens confirmable by anyone', async () => {
    const { countersign } = makeCountersign();
    const preview = countersign.preview(DELETE_CALL);
    expect(preview).not.toHaveProperty('audience');
    expect(decodeToken(preview.token).payload).not.toHaveProperty('aud');
    const verified = await countersign.confirm(preview.token, { audience: ALICE });
    expect(verified).not.toHaveProperty('audience');
  });

  it('checks the approver in inspect only when one is given', () => {
    const { countersign } = makeCountersign();
    const { token } = countersign.preview(DELETE_CALL, { audience: ALICE });
    expect(countersign.inspect(token).audience).toBe(ALICE);
    expect(countersign.inspect(token, { audience: ALICE }).audience).toBe(ALICE);
    expect(() => countersign.inspect(token, { audience: 'user:mallory' })).toThrow(AudienceMismatchError);
  });

  it('bounds the audience', () => {
    const { countersign } = makeCountersign();
    expect(() => countersign.preview(DELETE_CALL, { audience: '' })).toThrow();
    expect(() => countersign.preview(DELETE_CALL, { audience: 'x'.repeat(257) })).toThrow();
    expect(() => countersign.preview(DELETE_CALL, { audience: 'x'.repeat(256) })).not.toThrow();
  });
});

describe('MemorySpentTokenStore', () => {
  it('purges only expired records', async () => {
    const store = new MemorySpentTokenStore();
    await store.markSpent('a', 100);
    await store.markSpent('b', 200);
    expect(await store.purgeExpired(150)).toBe(1);
    expect(store.size).toBe(1);
    expect(await store.markSpent('b', 200)).toBe(false);
  });
});
