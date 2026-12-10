import { z } from 'zod';

/** Compose passes unset optional variables as empty strings; treat those as absent. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const envSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
    /** base64url, at least 32 bytes. Both example backends share it so tokens verify in either. */
    COUNTERSIGN_SECRET: z.string().min(43),
    COUNTERSIGN_KID: z.string().min(1).default('demo-1'),
    COUNTERSIGN_TTL_SECONDS: z.coerce.number().int().min(1).max(86_400).default(120),
    /** Postgres for the spent-token store. Without it, spent tokens live in memory. */
    DATABASE_URL: z.url().optional(),
    /** `scripted` (default) needs nothing and spends nothing; `openai` calls a model. */
    AGENT_MODE: z.enum(['scripted', 'openai']).default('scripted'),
    /** Any OpenAI-compatible Chat Completions API, up to the version: `https://api.openai.com/v1`. */
    AGENT_BASE_URL: optional(z.url({ protocol: /^https?$/ })),
    AGENT_API_KEY: optional(z.string().min(1)),
    AGENT_MODEL: optional(z.string().min(1)),
    AGENT_MAX_REQUESTS_PER_MINUTE: z.coerce.number().int().min(1).max(600).default(10),
    AGENT_TIMEOUT_MS: z.coerce.number().int().min(100).max(120_000).default(15_000),
  })
  .refine((env) => env.AGENT_MODE !== 'openai' || (env.AGENT_BASE_URL && env.AGENT_MODEL), {
    error: 'AGENT_MODE=openai needs AGENT_BASE_URL and AGENT_MODEL',
    path: ['AGENT_MODE'],
  });

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) throw new Error(`invalid environment:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}
