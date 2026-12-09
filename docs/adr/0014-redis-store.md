# 0014. Redis spent-token store

Status: accepted · 2026-12-09

## Context

Single use needs a store shared by every process that confirms tokens (ADR 0002). Many agent
stacks already run Redis or Valkey and no Postgres, and adding a database only to remember
spent token ids is a poor trade.

## Decision

`RedisSpentTokenStore` in both languages spends a token with one command:
`SET <prefix><jti> 1 NX EXAT <expiresAt>`.

- `NX` writes only if the key is absent, atomically on the server, so of any number of
  concurrent confirms exactly one gets `OK`. No transaction, script or lock.
- `EXAT` is the token's expiry plus the configured leeway, which `Countersign` already passes
  as `expiresAt`. Redis deletes the key when the token can no longer be confirmed anyway, so
  `purgeExpired` returns 0.
- Default prefix `countersign:spent:` in both languages, so services in either language can
  share one Redis.
- TypeScript: the package imports no Redis client. The store takes any object with a
  `set(key, value, { condition: 'NX', expiration: { type: 'EXAT', value } })` method, which a
  node-redis 5+ client or cluster already is; other clients need a one-line wrapper. This keeps
  the single runtime dependency and lets it run on Workers with any client.
- Python: redis-py's asyncio client behind a new `redis` extra, the same way SQLAlchemy sits
  behind `postgres`.

Tests: a recording fake checks the exact command in every run. Against a real Redis
(`REDIS_URL`, a service container in CI), both suites check single use, the expiry Redis
stores, a replay through `Countersign`, and sixteen concurrent confirms of one token over eight
connections, of which exactly one succeeds and fifteen fail as `spent`.

## Consequences

- Expiry is decided by the Redis server's clock. If it runs ahead of the application clock by
  more than the leeway, a key can disappear while the application still accepts the token, and
  that token could be confirmed twice in the gap. Keep clocks in sync or raise `leewaySeconds`.
- Redis durability applies: with persistence off, a restart forgets which unexpired tokens were
  spent. Tokens live five minutes by default, which bounds the exposure; use AOF where that
  matters.
