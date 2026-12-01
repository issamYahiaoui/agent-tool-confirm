import type { SpentTokenStore } from '../ports/spent-token-store.ts';

/**
 * Keeps spent token ids in process memory. Correct for a single process; use the
 * Postgres store when more than one process confirms tokens.
 */
export class MemorySpentTokenStore implements SpentTokenStore {
  readonly #spent = new Map<string, number>();

  markSpent(jti: string, expiresAt: number): Promise<boolean> {
    if (this.#spent.has(jti)) return Promise.resolve(false);
    this.#spent.set(jti, expiresAt);
    return Promise.resolve(true);
  }

  purgeExpired(now: number): Promise<number> {
    let removed = 0;
    for (const [jti, expiresAt] of this.#spent) {
      if (expiresAt < now) {
        this.#spent.delete(jti);
        removed += 1;
      }
    }
    return Promise.resolve(removed);
  }

  get size(): number {
    return this.#spent.size;
  }
}
