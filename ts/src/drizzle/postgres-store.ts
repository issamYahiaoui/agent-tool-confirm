import { lt } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { SpentTokenStore } from '../ports/spent-token-store.ts';
import { spentTokens } from './schema.ts';

/** Any Drizzle Postgres database. The store only touches its own table, so the schema does not matter. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- schema type is irrelevant here
export type AnyPgDatabase = PgDatabase<PgQueryResultHKT, any>;

/**
 * Spent-token store on Postgres through Drizzle. Works with any Drizzle Postgres driver
 * (node-postgres, postgres.js, Neon, PGlite). Atomic through the primary key:
 * `INSERT ... ON CONFLICT DO NOTHING RETURNING` returns a row only for the first caller.
 */
export class PostgresSpentTokenStore implements SpentTokenStore {
  readonly #db: AnyPgDatabase;

  constructor(db: AnyPgDatabase) {
    this.#db = db;
  }

  async markSpent(jti: string, expiresAt: number): Promise<boolean> {
    const inserted = await this.#db
      .insert(spentTokens)
      .values({ jti, expiresAt: new Date(expiresAt * 1000) })
      .onConflictDoNothing({ target: spentTokens.jti })
      .returning({ jti: spentTokens.jti });
    return inserted.length === 1;
  }

  async purgeExpired(now: number): Promise<number> {
    const removed = await this.#db
      .delete(spentTokens)
      .where(lt(spentTokens.expiresAt, new Date(now * 1000)))
      .returning({ jti: spentTokens.jti });
    return removed.length;
  }
}
