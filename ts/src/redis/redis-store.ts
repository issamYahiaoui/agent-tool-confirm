import type { SpentTokenStore } from '../ports/spent-token-store.ts';

/** The `SET` options the store sends, in node-redis form (`redis` 5 and later). */
export interface RedisSetNxOptions {
  readonly condition: 'NX';
  readonly expiration: { readonly type: 'EXAT'; readonly value: number };
}

/**
 * The one command the store needs. A node-redis client or cluster (`redis` 5 or later) fits
 * as is; wrap any other client in an object with this method (see the README).
 * Resolves to `'OK'` when the key was written and `null` when it already existed.
 */
export interface RedisSetNxClient {
  set(key: string, value: string, options: RedisSetNxOptions): Promise<unknown>;
}

export interface RedisSpentTokenStoreOptions {
  /** Prepended to every token id. Default `countersign:spent:`, the same as the Python store. */
  readonly keyPrefix?: string;
}

export const DEFAULT_REDIS_KEY_PREFIX = 'countersign:spent:';

/**
 * Spent-token store on Redis or Valkey. One round trip per confirm:
 * `SET <prefix><jti> 1 NX EXAT <expiresAt>`. `NX` makes the first caller win and Redis
 * deletes the key itself once the token has expired, so `purgeExpired` has nothing to do.
 */
export class RedisSpentTokenStore implements SpentTokenStore {
  readonly #client: RedisSetNxClient;
  readonly #prefix: string;

  constructor(client: RedisSetNxClient, options: RedisSpentTokenStoreOptions = {}) {
    this.#client = client;
    this.#prefix = options.keyPrefix ?? DEFAULT_REDIS_KEY_PREFIX;
  }

  async markSpent(jti: string, expiresAt: number): Promise<boolean> {
    const reply = await this.#client.set(`${this.#prefix}${jti}`, '1', {
      condition: 'NX',
      expiration: { type: 'EXAT', value: Math.ceil(expiresAt) },
    });
    return reply === 'OK';
  }

  /** Redis expires the keys on its own; always 0. */
  purgeExpired(): Promise<number> {
    return Promise.resolve(0);
  }
}
