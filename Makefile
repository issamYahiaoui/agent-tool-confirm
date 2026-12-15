.PHONY: install dev obs obs-check build test lint typecheck vectors canonical-cases stats stats-check alembic-check bench demo e2e playground playground-e2e

install:
	pnpm install --frozen-lockfile
	cd python && uv sync --all-extras --frozen
	cd examples/fastapi-backend && uv sync --frozen

## Whole example stack: Postgres, NestJS and FastAPI backends, web card on :3000
dev:
	docker compose up --build

## Same stack plus Grafana, Prometheus and Tempo (grafana/otel-lgtm); dashboard on :3300
obs:
	docker compose --profile obs up --build

## After `make obs` and `make e2e`: every dashboard query returns data for both backends
obs-check:
	node scripts/obs-check.ts

build:
	pnpm -r build

lint:
	pnpm lint
	cd python && uv run ruff check . && uv run ruff format --check .
	cd examples/fastapi-backend && uv run ruff check . && uv run ruff format --check .

typecheck: build
	pnpm typecheck
	cd python && uv run pyright
	cd examples/fastapi-backend && uv run pyright

test: build canonical-cases
	pnpm test
	cd python && uv run pytest
	cd examples/fastapi-backend && uv run pytest

## Regenerate the cross-language vectors (both suites must still pass)
vectors:
	pnpm --filter agent-tool-confirm vectors

## Fresh random JSON values with their canonical bytes from TypeScript; pytest checks Python agrees.
## Reproduce a failure with CANONICAL_SEED=<seed> make canonical-cases
canonical-cases:
	pnpm --filter agent-tool-confirm canonical-cases

## Apply the Python package's Alembic revision to a fresh Postgres database (DATABASE_URL names the
## server), then run the TypeScript Postgres store against that database
alembic-check:
	url="$$(cd python && uv run python scripts/alembic_database.py)" && \
		ALEMBIC_DATABASE_URL="$$url" pnpm --filter agent-tool-confirm exec vitest run test/alembic-database.test.ts

## "By the numbers": measure, then render the README table
stats:
	node scripts/stats.ts collect
	node scripts/stats.ts render

## Fails if the README table no longer matches the committed numbers
stats-check:
	node scripts/stats.ts check

bench:
	pnpm --filter agent-tool-confirm bench
	cd python && uv run python scripts/bench.py

## Short demo GIF and walkthrough video, recorded from the running stack
demo:
	node demo/record.ts

## Browser test against a running stack (make dev)
e2e:
	pnpm --filter @countersign-example/web e2e

## Build the site and serve it; the playground is at http://localhost:4173/playground/ and the
## API reference (TypeDoc and pdoc, so run `make install` first) at http://localhost:4173/api/
playground:
	node site/build.ts
	node site/serve.ts 4173

## Build the site and drive the playground and the API reference in Chromium (desktop and phone)
playground-e2e:
	node site/build.ts
	pnpm --filter @countersign/site e2e
