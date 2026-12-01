# Changelog

All notable changes are recorded here by semantic-release when commits land on `main`.
Versions stay below 1.0.0 until the public API is stable.

## Unreleased

### Features

- TypeScript core: `preview`, `inspect`, `confirm` and `reject` over HMAC-SHA256 and Ed25519 tokens, with a single-use spent-token store port and an in-memory store.
- Python core with the same API, producing byte-identical tokens, checked against shared cross-language vectors.
- Postgres spent-token stores: Drizzle (TypeScript) and SQLAlchemy (Python) over one shared table and migration.
- NestJS guard, decorator and module; FastAPI dependency; the same error codes and HTTP statuses in both.
- Example: Next.js approve or reject card driving a NestJS backend and a FastAPI backend, with `docker compose up`.
