import { createClient } from 'redis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Countersign, HmacKey, TokenSpentError, type SpentTokenStore } from '../src/index.ts';
import { RedisSpentTokenStore, type RedisSetNxClient, type RedisSetNxOptions } from '../src/redis/index.ts';
import { DELETE_CALL, SECRET } from './helpers.ts';

/** Records the commands and answers like Redis would for `SET ... NX`. */
class RecordingClient implements RedisSetNxClient {
  readonly calls: { key: string; value: string; options: RedisSetNxOptions }[] = [];
  readonly #keys = new Set<string>();

  set(key: string, value: string, options: RedisSetNxOptions): Promise<'OK' | null> {
    this.calls.push({ key, value, options });
    if (this.#keys.has(key)) return Promise.resolve(null);
    this.#keys.add(key);
    return Promise.resolve('OK');
  }
}

describe('RedisSpentTokenStore commands', () => {
  it('sends SET <prefix><jti> 1 NX EXAT <expiresAt>', async () => {
    const client = new RecordingClient();
    const store = new RedisSpentTokenStore(client);
    expect(await store.markSpent('abc', 2_000_000_000)).toBe(true);
    expect(client.calls).toEqual([
      {
        key: 'countersign:spent:abc',
        value: '1',
        options: { condition: 'NX', expiration: { type: 'EXAT', value: 2_000_000_000 } },
      },
    ]);
  });

  it('reports a second spend of the same id as already spent', async () => {
    const store = new RedisSpentTokenStore(new RecordingClient());
    expect(await store.markSpent('abc', 2_000_000_000)).toBe(true);
    expect(await store.markSpent('abc', 2_000_000_000)).toBe(false);
  });

  it('uses a custom key prefix and rounds a fractional expiry up', async () => {
    const client = new RecordingClient();
    await new RedisSpentTokenStore(client, { keyPrefix: 'app:' }).markSpent('abc', 10.2);
    expect(client.calls[0]?.key).toBe('app:abc');
    expect(client.calls[0]?.options.expiration.value).toBe(11);
  });

  it('leaves expiry to Redis', async () => {
    expect(
      await (new RedisSpentTokenStore(new RecordingClient()) as SpentTokenStore).purgeExpired(3_000_000_000),
    ).toBe(0);
  });
});

const redisUrl = process.env['REDIS_URL'];

/** Real Redis needs the real clock: a key whose EXAT is already past is dropped at once. */
function realCountersign(store: RedisSpentTokenStore): Countersign {
  return new Countersign({ signer: new HmacKey({ kid: 'k1', secret: SECRET }), store });
}

describe.skipIf(!redisUrl)('RedisSpentTokenStore on Redis (REDIS_URL)', () => {
  const clients: { destroy(): void }[] = [];
  const prefix = `countersign-test:${String(process.pid)}:${String(Date.now())}:`;

  async function connect() {
    const client = createClient({ url: redisUrl ?? '' });
    await client.connect();
    clients.push(client);
    return client;
  }

  let store: RedisSpentTokenStore;
  beforeAll(async () => {
    store = new RedisSpentTokenStore(await connect(), { keyPrefix: prefix });
  });
  afterAll(() => {
    for (const client of clients) client.destroy();
  });

  const later = () => Math.floor(Date.now() / 1000) + 300;

  it('spends a token id exactly once', async () => {
    expect(await store.markSpent('jti-once', later())).toBe(true);
    expect(await store.markSpent('jti-once', later())).toBe(false);
  });

  it('sets the expiry Redis will delete the key at', async () => {
    const client = await connect();
    const expiresAt = later();
    await store.markSpent('jti-ttl', expiresAt);
    expect(await client.expireTime(`${prefix}jti-ttl`)).toBe(expiresAt);
  });

  it('lets exactly one of many concurrent confirms on separate connections win', async () => {
    const stores = await Promise.all(
      Array.from({ length: 8 }, async () => new RedisSpentTokenStore(await connect(), { keyPrefix: prefix })),
    );
    const { token } = realCountersign(stores[0] as RedisSpentTokenStore).preview(DELETE_CALL);
    const outcomes = await Promise.allSettled(
      stores.flatMap((s) => [realCountersign(s).confirm(token), realCountersign(s).confirm(token)]),
    );
    const won = outcomes.filter((o) => o.status === 'fulfilled');
    const refused = outcomes.filter((o) => o.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(refused).toHaveLength(15);
    for (const o of refused) expect(o.reason).toBeInstanceOf(TokenSpentError);
  });

  it('blocks a replay through Countersign', async () => {
    const countersign = realCountersign(store);
    const { token } = countersign.preview(DELETE_CALL);
    await countersign.confirm(token);
    await expect(countersign.confirm(token)).rejects.toBeInstanceOf(TokenSpentError);
  });
});
