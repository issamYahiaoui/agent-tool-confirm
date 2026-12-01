import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle as drizzleNodePg } from 'drizzle-orm/node-postgres';
import { migrate as migrateNodePg } from 'drizzle-orm/node-postgres/migrator';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresSpentTokenStore, migrationsFolder } from '../src/drizzle/index.ts';
import { TokenSpentError } from '../src/index.ts';
import { DELETE_CALL, makeCountersign } from './helpers.ts';

interface Harness {
  store: PostgresSpentTokenStore;
  reset: () => Promise<void>;
  close: () => Promise<void>;
}

async function pglite(): Promise<Harness> {
  const client = new PGlite();
  const db = drizzlePglite({ client });
  await migratePglite(db, { migrationsFolder });
  return {
    store: new PostgresSpentTokenStore(db),
    reset: async () => {
      await db.execute(sql`truncate countersign_spent_tokens`);
    },
    close: () => client.close(),
  };
}

async function nodePostgres(url: string): Promise<Harness> {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  const db = drizzleNodePg({ client: pool });
  await migrateNodePg(db, { migrationsFolder });
  return {
    store: new PostgresSpentTokenStore(db),
    reset: async () => {
      await db.execute(sql`truncate countersign_spent_tokens`);
    },
    close: () => pool.end(),
  };
}

const targets: [string, () => Promise<Harness>][] = [['PGlite', pglite]];
const databaseUrl = process.env['DATABASE_URL'];
if (databaseUrl) targets.push(['Postgres (DATABASE_URL)', () => nodePostgres(databaseUrl)]);

describe.each(targets)('PostgresSpentTokenStore on %s', (_name, connect) => {
  let harness: Harness;
  beforeAll(async () => {
    harness = await connect();
    await harness.reset();
  });
  afterAll(async () => harness.close());

  it('spends a token id exactly once', async () => {
    expect(await harness.store.markSpent('jti-once', 2_000_000_000)).toBe(true);
    expect(await harness.store.markSpent('jti-once', 2_000_000_000)).toBe(false);
  });

  it('lets one of many concurrent spends win', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => harness.store.markSpent('jti-race', 2_000_000_000)),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('purges only expired records', async () => {
    await harness.store.markSpent('jti-old', 1_000);
    await harness.store.markSpent('jti-new', 3_000_000_000);
    expect(await harness.store.purgeExpired(2_000)).toBe(1);
    expect(await harness.store.markSpent('jti-new', 3_000_000_000)).toBe(false);
  });

  it('blocks replays through Countersign', async () => {
    const { countersign } = makeCountersign({ store: harness.store });
    const { token } = countersign.preview(DELETE_CALL);
    await countersign.confirm(token);
    await expect(countersign.confirm(token)).rejects.toBeInstanceOf(TokenSpentError);
  });
});
