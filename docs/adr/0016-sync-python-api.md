# 0016. A synchronous Python API

Status: accepted · 2026-12-11

## Context

`Countersign.confirm` and `reject` are coroutines because spending a token is I/O. Django
views, Flask handlers, Celery tasks and scripts are not async. Running the async API from them
means `asyncio.run` per request or `async_to_sync`, which costs an event loop per call and
does not mix with a blocking SQLAlchemy engine or a connection pool the app already owns.

## Decision

`SyncCountersign` beside `Countersign`, with a blocking `confirm` and `reject`.

- Signing, verification, expiry, tool and audience checks move into a shared base class,
  `CountersignCore`. They were never I/O, so `preview` and `inspect` are the same methods in
  both front ends. Only spending differs: each class awaits or calls its own store. A refusal
  is decided by exactly the same code in both.
- A second port, `SyncSpentTokenStore`, with the same two methods without `async`. Its
  contract is the async one: `mark_spent` is atomic, and two concurrent calls cannot both win.
- Two stores: `SyncMemorySpentTokenStore` (a `threading.Lock`, one process) and
  `SyncSqlSpentTokenStore` on a SQLAlchemy `Engine`. The SQL store writes the same table with
  the same primary-key insert as the async store and the TypeScript store, so services in any
  of them can share one database.
- No sync Redis store yet; the async one stays the only Redis option until someone needs it.

Tests: the shared cross-language vectors run through `SyncCountersign`, and the store race
(ten threads spending one id; sixty-four threads confirming one token through the memory store)
runs on SQLite and, in CI, on Postgres.

## Consequences

- Two front ends to keep in step. The shared base keeps the duplicated part to the two
  spending methods, and the vector suite runs through both.
- Tokens do not record which front end made them, so a token previewed by one is confirmed by
  the other when they share keys and a store.
