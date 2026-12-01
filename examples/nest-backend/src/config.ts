import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
  /** base64url, at least 32 bytes. Both example backends share it so tokens verify in either. */
  COUNTERSIGN_SECRET: z.string().min(43),
  COUNTERSIGN_KID: z.string().min(1).default('demo-1'),
  COUNTERSIGN_TTL_SECONDS: z.coerce.number().int().min(1).max(86_400).default(120),
  /** Postgres for the spent-token store. Without it, spent tokens live in memory. */
  DATABASE_URL: z.url().optional(),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) throw new Error(`invalid environment:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}
