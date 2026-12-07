import { z } from 'zod';

/** The environment variable the `*FromEnv` loaders read when no other name is given. */
export const DEFAULT_KEY_RING_VARIABLE = 'COUNTERSIGN_KEYS';

const kid = z.string().min(1).max(64);
const base64url = z.string().regex(/^[A-Za-z0-9_-]+$/, 'must be base64url without padding');

const hmacEntrySchema = z.strictObject({
  kid,
  alg: z.literal('HS256'),
  /** base64url, at least 32 bytes. */
  secret: base64url,
  active: z.boolean().default(false),
});

const ed25519EntrySchema = z
  .strictObject({
    kid,
    alg: z.literal('EdDSA'),
    /** Raw 32-byte private seed, base64url. Needed to sign. */
    seed: base64url.optional(),
    /** Raw 32-byte public key, base64url. Enough to verify. */
    publicKey: base64url.optional(),
    active: z.boolean().default(false),
  })
  .refine((entry) => (entry.seed === undefined) !== (entry.publicKey === undefined), {
    error: 'an EdDSA key needs exactly one of "seed" or "publicKey"',
  });

const entrySchema = z.discriminatedUnion('alg', [hmacEntrySchema, ed25519EntrySchema]);

const keyRingSchema = z
  .array(entrySchema)
  .min(1)
  .superRefine((entries, ctx) => {
    const seen = new Set<string>();
    for (const [index, entry] of entries.entries()) {
      if (seen.has(entry.kid)) {
        ctx.addIssue({ code: 'custom', path: [index, 'kid'], message: `duplicate key id "${entry.kid}"` });
      }
      seen.add(entry.kid);
    }
    const active = entries.filter((entry) => entry.active);
    if (active.length !== 1) {
      ctx.addIssue({ code: 'custom', message: `exactly one key must be active, found ${active.length}` });
    } else if (active[0]?.alg === 'EdDSA' && active[0].seed === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: `the active key "${active[0].kid}" cannot sign: give it a "seed", not a "publicKey"`,
      });
    }
  });

/** One key of a ring, as written in configuration. */
export type KeyRingEntry = z.output<typeof entrySchema>;

/** The configuration is not a valid key ring. The message never contains key material. */
export class KeyRingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KeyRingError';
  }
}

/**
 * Parses and validates a key ring written as JSON: an array of
 * `{ kid, alg: "HS256", secret, active? }` and `{ kid, alg: "EdDSA", seed | publicKey, active? }`,
 * with exactly one active key that can sign. Key material stays base64url; the loaders build keys.
 */
export function parseKeyRing(json: string): KeyRingEntry[] {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    // The parser's own message can quote the input, which holds secrets.
    throw new KeyRingError('key ring is not valid JSON');
  }
  const parsed = keyRingSchema.safeParse(value);
  if (!parsed.success) throw new KeyRingError(`invalid key ring:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** Reads the ring's JSON from an environment-like record, or fails naming the variable. */
export function keyRingJsonFrom(env: Readonly<Record<string, unknown>>, variable: string): string {
  const value = env[variable];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new KeyRingError(`environment variable ${variable} is not set`);
  }
  return value;
}

/**
 * Builds keys for each entry, active one first, wrapping a key's own error (a short secret, a
 * seed of the wrong size) with the key id it belongs to.
 */
export function buildKeyRing<S, V>(
  entries: readonly KeyRingEntry[],
  build: { signer: (entry: KeyRingEntry) => S; verifier: (entry: KeyRingEntry) => V },
): { signer: S; verifiers: V[] } {
  const attempt = <T>(entry: KeyRingEntry, make: (entry: KeyRingEntry) => T): T => {
    try {
      return make(entry);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unusable key';
      throw new KeyRingError(`key "${entry.kid}": ${reason}`);
    }
  };
  const active = entries.find((entry) => entry.active);
  if (active === undefined) throw new KeyRingError('exactly one key must be active, found 0');
  return {
    signer: attempt(active, build.signer),
    verifiers: entries.filter((entry) => !entry.active).map((entry) => attempt(entry, build.verifier)),
  };
}
