import { describe, expect, it } from 'vitest';
import { PlaygroundSession, describeToken, isPreview, tamper, type Outcome } from '../playground/session.ts';
import { PRESETS } from '../playground/presets.ts';

const secret = new Uint8Array(32).fill(9);
const call = { name: 'refund_payment', arguments: { amountCents: 4999, customerId: 'cus_1001' } };

async function signed(
  session: PlaygroundSession,
  options: { ttlSeconds: number; audience?: string } = { ttlSeconds: 60 },
) {
  const result = await session.preview(call, options);
  if (!isPreview(result)) throw new Error('expected a preview');
  return result.token;
}

const code = (outcome: Outcome) => (outcome.ok ? 'ok' : outcome.code);

describe('PlaygroundSession', () => {
  it('confirms once, then refuses the replay', async () => {
    const session = new PlaygroundSession({ secret, clock: () => 1_000 });
    const token = await signed(session);
    const first = await session.confirm(token);
    expect(first.ok && first.verified.call).toEqual(call);
    expect(code(await session.confirm(token))).toBe('spent');
  });

  it('refuses a tampered token and names the change', async () => {
    const session = new PlaygroundSession({ secret, clock: () => 1_000 });
    const changed = tamper(await signed(session));
    expect(changed.change).toBe('amountCents: 4999 → 499900');
    expect(describeToken(changed.token)).toContain('499900');
    expect(code(await session.confirm(changed.token))).toBe('bad_signature');
  });

  it('refuses a token signed with another key under the same id', async () => {
    const session = new PlaygroundSession({ secret, clock: () => 1_000 });
    expect(code(await session.confirm(await session.forge(call, 60)))).toBe('bad_signature');
  });

  it('refuses after the clock moves past expiry, and not a second before', async () => {
    const session = new PlaygroundSession({ secret, clock: () => 1_000 });
    const token = await signed(session, { ttlSeconds: 30 });
    session.fastForward(30);
    expect((await session.inspect(token)).ok).toBe(true);
    session.fastForward(1);
    expect(code(await session.confirm(token))).toBe('expired');
  });

  it('enforces the approver', async () => {
    const session = new PlaygroundSession({ secret, clock: () => 1_000 });
    const token = await signed(session, { ttlSeconds: 60, audience: 'user:alice' });
    expect(code(await session.confirm(token, 'user:bob'))).toBe('wrong_audience');
    expect(code(await session.reject(token, 'user:alice'))).toBe('ok');
    expect(code(await session.confirm(token, 'user:alice'))).toBe('spent');
  });

  it('turns invalid calls into readable refusals', async () => {
    const session = new PlaygroundSession({ secret });
    const bad = await session.preview({ name: 'has spaces', arguments: {} }, { ttlSeconds: 60 });
    expect(isPreview(bad)).toBe(false);
    expect(!isPreview(bad) && !bad.ok && bad.message).toMatch(/tool name/);
    const badTtl = await session.preview(call, { ttlSeconds: 0 });
    expect(!isPreview(badTtl) && !badTtl.ok && badTtl.code).toBe('invalid_input');
    expect(code(await session.inspect('nope'))).toBe('malformed');
  });

  it('signs every preset', async () => {
    const session = new PlaygroundSession({ secret });
    for (const preset of PRESETS)
      expect(isPreview(await session.preview(preset.call, { ttlSeconds: 60 }))).toBe(true);
  });
});
