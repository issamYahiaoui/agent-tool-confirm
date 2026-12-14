// The Postgres store on a database whose table was created by the Python package's Alembic
// revision, not by drizzle-kit. `make alembic-check` sets ALEMBIC_DATABASE_URL after running
// `alembic upgrade countersign@head`; without it this file is skipped.
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresSpentTokenStore } from '../src/drizzle/index.ts';
import { TokenSpentError } from '../src/index.ts';
import { DELETE_CALL, makeCountersign } from './helpers.ts';

const url = process.env['ALEMBIC_DATABASE_URL'];

describe.skipIf(!url)('PostgresSpentTokenStore on a table made by Alembic', () => {
  let pool: pg.Pool;
  let store: PostgresSpentTokenStore;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url, max: 10 });
    const db = drizzle({ client: pool });
    const applied = await db.execute<{ version_num: string }>(sql`select version_num from alembic_version`);
    expect(applied.rows.map((row) => row.version_num)).toEqual(['countersign_0000']);
    const drizzleRan = await db.execute(sql`select to_regclass('drizzle.__drizzle_migrations') as t`);
    expect(drizzleRan.rows[0]).toEqual({ t: null });
    await db.execute(sql`truncate countersign_spent_tokens`);
    store = new PostgresSpentTokenStore(db);
  });
  afterAll(async () => pool.end());

  it('spends a token id exactly once', async () => {
    expect(await store.markSpent('jti-once', 2_000_000_000)).toBe(true);
    expect(await store.markSpent('jti-once', 2_000_000_000)).toBe(false);
  });

  it('lets one of many concurrent spends win', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => store.markSpent('jti-race', 2_000_000_000)),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('purges only expired records', async () => {
    await store.markSpent('jti-old', 1_000);
    await store.markSpent('jti-new', 3_000_000_000);
    expect(await store.purgeExpired(2_000)).toBe(1);
    expect(await store.markSpent('jti-new', 3_000_000_000)).toBe(false);
  });

  it('blocks replays through Countersign', async () => {
    const { countersign } = makeCountersign({ store });
    const { token } = countersign.preview(DELETE_CALL);
    await countersign.confirm(token);
    await expect(countersign.confirm(token)).rejects.toBeInstanceOf(TokenSpentError);
  });
});
