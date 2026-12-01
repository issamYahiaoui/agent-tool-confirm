import { MemorySpentTokenStore, type SpentTokenStore } from 'agent-tool-confirm';
import { PostgresSpentTokenStore, migrationsFolder } from 'agent-tool-confirm/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

/** Postgres when a URL is configured (shared by both backends), memory otherwise. */
export async function createSpentTokenStore(databaseUrl: string | undefined): Promise<SpentTokenStore> {
  if (!databaseUrl) return new MemorySpentTokenStore();
  const db = drizzle({ client: new pg.Pool({ connectionString: databaseUrl, max: 5 }) });
  await migrate(db, { migrationsFolder });
  return new PostgresSpentTokenStore(db);
}
