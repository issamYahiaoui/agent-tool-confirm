# 0019. Scheduled purge of spent-token records

Status: accepted · 2026-12-16

## Context

Every store has had `purgeExpired(now)` since ADR 0002, but nothing called it. A Postgres table
of spent tokens grew by one row per confirm or reject for as long as the app ran, and the memory
store grew in the same way inside the process. Callers also had to compute `now` themselves and
remember to use the same clock as `Countersign`.

## Decision

- `Countersign.purgeExpired()` (Python: `purge_expired()`, async and sync) purges with the
  instance's own clock. Records are written with the token's expiry plus the leeway, so a record
  goes only once its token can no longer verify.
- A framework-free scheduler in the application layer: `schedulePurge(target, { everySeconds })`
  in TypeScript (a `setInterval`, unref'd so it never keeps Node alive), and
  `purge_periodically` / `purging(...)` in Python (an asyncio task, cancelled when the block
  exits). Both take any object with `purgeExpired()`, so they are tested with fakes.
- One purge at a time: a tick that arrives while a purge is still running is skipped. A failure
  goes to an error callback (logged by default) and never stops the schedule.
- Integrations stay thin: `CountersignModule.forRoot({ purge })` registers a `CountersignPurger`
  provider that starts on application bootstrap and stops on shutdown; the FastAPI integration
  offers `purge_lifespan(countersign)` for `FastAPI(lifespan=...)`.
- Default interval 300 seconds, the default token lifetime. The table then holds at most about
  two lifetimes of rows. The interval is validated (whole seconds, 1 to 86,400).
- Off by default. Turning it on is one option, but a library should not start timers or issue
  deletes the app did not ask for. The Redis store never needs it.

Tests drive the schedule with a fake clock: Vitest fake timers in TypeScript, an injected
`sleep` in Python. They show expired rows removed and live rows kept, the default interval,
leeway being respected, a skipped overlapping tick, a failure followed by a successful purge,
and that nothing runs after shutdown.

## Consequences

- With several replicas, each one purges. The delete is idempotent, so the cost is one extra
  query per replica per interval; no leader election.
- Sync Python apps (Django, Flask) get `SyncCountersign.purge_expired()` but no scheduler: they
  already have cron, Celery beat or a management command for this.
- Purging uses the application clock. If replicas' clocks disagree, the one that runs ahead
  deletes a record up to that difference early; keep clocks in sync or raise the leeway, as for
  token expiry itself.
