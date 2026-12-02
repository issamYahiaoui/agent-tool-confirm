// Writes spec/vectors.json: tokens both implementations must produce and verify byte for byte.
// Run: pnpm --filter agent-tool-confirm vectors
import { writeFileSync } from 'node:fs';
import {
  canonicalJson,
  Countersign,
  Ed25519Signer,
  HmacKey,
  MemorySpentTokenStore,
  TOKEN_PREFIX,
} from '../src/index.ts';
import type { Signer, ToolCall } from '../src/index.ts';

const HMAC_SECRET = Buffer.from('countersign-test-vector-hmac-key-0001', 'utf8').toString('base64url');
const ED_SEED = Buffer.alloc(32, 0x2a).toString('base64url');
const IAT = 1_767_225_600; // 2026-01-01T00:00:00Z
const hmac = new HmacKey({ kid: 'hmac-1', secret: HMAC_SECRET });
const ed = new Ed25519Signer({ kid: 'ed-1', seed: ED_SEED });
const otherHmac = new HmacKey({ kid: 'hmac-1', secret: Buffer.alloc(32, 1) });

const calls: Record<string, ToolCall> = {
  simple: { name: 'delete_customer', arguments: { customerId: 'cus_42' } },
  nested: {
    name: 'payments.refund',
    arguments: {
      amount: 1999,
      currency: 'EUR',
      reason: 'duplicate',
      meta: { ticket: 'T-1', tags: ['a', 'b'] },
    },
  },
  unicode: { name: 'send_message', arguments: { to: 'Zoë', text: 'مرحبا \u{1F44B} "quoted"\n', ﬁle: 1 } },
  numbers: { name: 'scale', arguments: { a: 1.5, b: -0.25, c: 1e-7, d: 9007199254740991, e: 0, f: 100 } },
  empty: { name: 'noop', arguments: {} },
};

function sign(signer: Signer, call: ToolCall, jti: string, ttlSeconds = 300, audience?: string): string {
  const cs = new Countersign({
    signer,
    store: new MemorySpentTokenStore(),
    now: () => IAT + 0.75,
    newTokenId: () => jti,
  });
  return cs.preview(call, { ttlSeconds, ...(audience === undefined ? {} : { audience }) }).token;
}

/** Signs a raw payload, bypassing the library's validation, to build malformed-but-signed tokens. */
function signRaw(payload: Record<string, unknown>): string {
  const signingInput = `${TOKEN_PREFIX}.${Buffer.from(canonicalJson(payload)).toString('base64url')}`;
  return `${signingInput}.${Buffer.from(hmac.sign(Buffer.from(signingInput, 'ascii'))).toString('base64url')}`;
}

const SIMPLE = calls['simple'] as ToolCall;

function first<T>(items: T[]): T {
  const [item] = items;
  if (item === undefined) throw new Error('no items');
  return item;
}

interface SignCase {
  name: string;
  key: 'hmac' | 'ed25519';
  call: ToolCall;
  iat: number;
  ttl: number;
  jti: string;
  audience?: string;
  token: string;
}

const APPROVER = 'user:7f3a';

const signCases: SignCase[] = Object.entries(calls).flatMap(([name, call], i): SignCase[] => [
  {
    name: `hmac/${name}`,
    key: 'hmac',
    call,
    iat: IAT,
    ttl: 300,
    jti: `hmac-vector-${i}-aaaaaaaaaa`.slice(0, 22),
    token: '',
  },
  {
    name: `ed25519/${name}`,
    key: 'ed25519',
    call,
    iat: IAT,
    ttl: 300,
    jti: `ed25519-vector-${i}-aaaaa`.slice(0, 22),
    token: '',
  },
]);
signCases.push(
  {
    name: 'hmac/simple bound to an audience',
    key: 'hmac',
    call: SIMPLE,
    iat: IAT,
    ttl: 300,
    jti: 'hmac-audience-vector-a',
    audience: APPROVER,
    token: '',
  },
  {
    name: 'ed25519/simple bound to a unicode audience',
    key: 'ed25519',
    call: SIMPLE,
    iat: IAT,
    ttl: 300,
    jti: 'ed-audience-vector-aaa',
    audience: 'approver Zoë \u{1F44B}',
    token: '',
  },
);
for (const c of signCases) c.token = sign(c.key === 'hmac' ? hmac : ed, c.call, c.jti, c.ttl, c.audience);

const ED_SIMPLE = first(signCases.filter((c) => c.name === 'ed25519/simple')).token;
const base = first(signCases).token;
const [prefix, body, sig] = base.split('.') as [string, string, string];
const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
  call: { arguments: Record<string, unknown> };
};
payload.call.arguments['customerId'] = 'cus_1';
const tampered = `${prefix}.${Buffer.from(canonicalJson(payload)).toString('base64url')}.${sig}`;

const BOUND = first(signCases.filter((c) => c.audience === APPROVER)).token;
const boundPayload = JSON.parse(
  Buffer.from(BOUND.split('.')[1] ?? '', 'base64url').toString('utf8'),
) as Record<string, unknown>;
const rebound = `${prefix}.${Buffer.from(canonicalJson({ ...boundPayload, aud: 'user:attacker' })).toString('base64url')}.${BOUND.split('.')[2] ?? ''}`;

interface VerifyCase {
  name: string;
  token: string;
  now: number;
  audience?: string;
  expect: { ok: ToolCall } | { error: string };
}

const verifyCases: VerifyCase[] = [
  { name: 'valid hmac', token: base, now: IAT + 10, expect: { ok: SIMPLE } },
  { name: 'valid ed25519', token: ED_SIMPLE, now: IAT + 10, expect: { ok: SIMPLE } },
  { name: 'last valid second', token: base, now: IAT + 300, expect: { ok: SIMPLE } },
  { name: 'expired', token: base, now: IAT + 301, expect: { error: 'expired' } },
  { name: 'tampered arguments', token: tampered, now: IAT + 10, expect: { error: 'bad_signature' } },
  {
    name: 'wrong key, same kid',
    token: sign(otherHmac, SIMPLE, 'wrong-key-vector-aaaaa'),
    now: IAT + 10,
    expect: { error: 'bad_signature' },
  },
  {
    name: 'unknown kid',
    token: sign(new HmacKey({ kid: 'retired', secret: HMAC_SECRET }), SIMPLE, 'unknown-kid-vector-aaa'),
    now: IAT + 10,
    expect: { error: 'unknown_key' },
  },
  {
    name: 'wrong prefix',
    token: base.replace('ctsg1.', 'ctsg2.'),
    now: IAT + 10,
    expect: { error: 'malformed' },
  },
  { name: 'truncated', token: `${prefix}.${body}`, now: IAT + 10, expect: { error: 'malformed' } },
  { name: 'audience matches', token: BOUND, now: IAT + 10, audience: APPROVER, expect: { ok: SIMPLE } },
  {
    name: 'audience mismatch',
    token: BOUND,
    now: IAT + 10,
    audience: 'user:other',
    expect: { error: 'wrong_audience' },
  },
  { name: 'audience missing', token: BOUND, now: IAT + 10, expect: { error: 'wrong_audience' } },
  {
    name: 'audience differs only in case',
    token: BOUND,
    now: IAT + 10,
    audience: APPROVER.toUpperCase(),
    expect: { error: 'wrong_audience' },
  },
  {
    name: 'unbound token, audience given',
    token: base,
    now: IAT + 10,
    audience: APPROVER,
    expect: { ok: SIMPLE },
  },
  {
    name: 'bound token expired, audience mismatch',
    token: BOUND,
    now: IAT + 301,
    audience: 'user:other',
    expect: { error: 'expired' },
  },
  {
    name: 'audience rewritten',
    token: rebound,
    now: IAT + 10,
    audience: 'user:attacker',
    expect: { error: 'bad_signature' },
  },
  {
    name: 'signed null audience',
    token: signRaw({ ...boundPayload, aud: null }),
    now: IAT + 10,
    expect: { error: 'malformed' },
  },
  {
    name: 'signed empty audience',
    token: signRaw({ ...boundPayload, aud: '' }),
    now: IAT + 10,
    audience: '',
    expect: { error: 'malformed' },
  },
];

/** 400 non-integral doubles from fixed bit patterns, to pin number formatting across languages. */
function sampleDoubles(count: number): number[] {
  let state = 0x2545f4914f6cdd1dn;
  const view = new DataView(new ArrayBuffer(8));
  const out: number[] = [];
  while (out.length < count) {
    state ^= state << 13n;
    state ^= state >> 7n;
    state ^= state << 17n;
    state &= 0xffffffffffffffffn;
    view.setBigUint64(0, state);
    const value = view.getFloat64(0);
    if (Number.isFinite(value) && !Number.isInteger(value)) out.push(value);
  }
  return out;
}

const vectors = {
  description:
    'Cross-language test vectors for Countersign tokens. Generated by ts/scripts/gen-vectors.ts; the TypeScript and Python test suites both check them. Do not edit by hand.',
  keys: {
    hmac: { kid: hmac.kid, secret: HMAC_SECRET },
    ed25519: { kid: ed.kid, seed: ED_SEED, publicKey: Buffer.from(ed.publicKey).toString('base64url') },
  },
  canonical: [
    { input: { b: 1, a: 2, '\u{1F600}': 3, ﬁ: 4 }, output: '{"a":2,"b":1,"\u{1F600}":3,"ﬁ":4}' },
    { input: [1.0, -0.0, 1.5, 1e-7, 1.5e-10, 123456789.125, 0.1, 1e-6, 9007199254740991], output: '' },
    { input: sampleDoubles(400), output: '' },
    { input: 'tab\t nl\n nul\u0000 quote" bs\\   é', output: '' },
  ].map((c) => ({ ...c, output: canonicalJson(c.input) })),
  sign: signCases,
  verify: verifyCases,
};

writeFileSync(new URL('../../spec/vectors.json', import.meta.url), `${JSON.stringify(vectors, null, 2)}\n`);
console.log(`wrote ${signCases.length} sign and ${verifyCases.length} verify vectors`);
