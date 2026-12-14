# 0017. An Alembic revision for the spent-token table

Status: accepted · 2026-12-14

## Context

The Postgres stores in both languages write one table, `countersign_spent_tokens`. Until now
the only migration was the drizzle-kit one in `ts/migrations/`, and the Python stores offered
`create_table()`, which is fine for tests but is not how a Python service changes a production
schema. Python services that manage their schema with Alembic had to copy the SQL into a
revision of their own by hand and keep it in step.

## Decision

Ship an Alembic revision inside the Python package, in `agent_tool_confirm/migrations/`, and
let applications add that folder to their own `version_locations`.

- The revision is the base of its own branch, labelled `countersign`, with no
  `down_revision`. It never joins the application's history: `alembic upgrade heads` applies
  both, `countersign@head` targets only ours, and an application can still declare
  `depends_on = "countersign_0000"` in a revision of its own that needs the table.
- The revision id, `countersign_0000`, is prefixed so it cannot collide with the
  application's ids. Later changes to the table follow as `countersign_0001` and onward on the
  same branch, next to a drizzle-kit migration with the same effect.
- The revision spells out its columns instead of importing the package's SQLAlchemy `Table`,
  so it stays what it was when it shipped even if the `Table` changes later.
- Alembic is an optional extra, `alembic`. The core package still depends only on Pydantic.
- The SQLAlchemy `Table` now declares `jti` as `Text`, as the drizzle-kit migration does;
  before, `create_table()` made it `VARCHAR` on Postgres. Both accept the same values.

The location is given as the package resource `agent_tool_confirm:migrations`, which Alembic
resolves through `importlib.resources`, so it works from a wheel and from a source checkout.
Because the resource name contains a colon, `path_separator` must be `space` (or `newline`),
not `os`.

## How it is checked

- On SQLite and Postgres, tests run `alembic init`, make the two edits the README asks for,
  upgrade, and use the sync store on the result; they also compare the result with the
  `Table` through Alembic's autogenerate comparison, downgrade, and adopt an existing table
  with `stamp`.
- On Postgres, the columns, types, defaults and index definitions made by the revision are
  compared with those made by `ts/migrations/0000_spent_tokens.sql` in another schema.
- `make alembic-check` (run in CI) applies only the revision to an empty database, then runs
  the TypeScript `PostgresSpentTokenStore` tests against that database without drizzle-kit.

## Consequences

- Two migrations describe one table. A schema change now ships in both, and the Postgres
  comparison test fails if they drift apart.
- Applications that created the table already need one `alembic stamp countersign@head`.
