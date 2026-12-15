export { PostgresSpentTokenStore } from './postgres-store.ts';
export type { AnyPgDatabase } from './postgres-store.ts';
export { spentTokens } from './schema.ts';

import { fileURLToPath } from 'node:url';

/** Folder with the drizzle-kit migrations for the spent-token table; pass it to Drizzle's `migrate()`. */
export const migrationsFolder = fileURLToPath(new URL('../../migrations', import.meta.url));
