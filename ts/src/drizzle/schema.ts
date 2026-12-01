import { index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/** One row per spent token. Rows can be purged once `expires_at` has passed. */
export const spentTokens = pgTable(
  'countersign_spent_tokens',
  {
    jti: text('jti').primaryKey(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    spentAt: timestamp('spent_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('countersign_spent_tokens_expires_at_idx').on(table.expiresAt)],
);
