# 0003. Zod and Pydantic at the boundary, crypto from the platform

Status: accepted · 2026-12-01

## Context

The spec asks for a library without heavy dependencies. The standards require schema validation
at every boundary: tool calls going into `preview`, and token payloads coming back to `confirm`.

## Decision

- TypeScript: Zod is the one runtime dependency. It validates the tool call and the decoded payload (`z.strictObject`, `z.json()`); configuration values (TTL, leeway) too. HMAC and Ed25519 use `node:crypto`.
- Python: Pydantic v2 is the one runtime dependency (`ToolCall`, `TokenPayload`, strict mode). HMAC comes from the standard library; Ed25519 needs `cryptography`, installed with the `ed25519` extra. SQLAlchemy and FastAPI are extras too.
- NestJS and Drizzle are optional peer dependencies, loaded only from the `/nestjs` and `/drizzle` subpaths.

Ports and adapters inside each package: `domain` (canonical JSON, token codec, errors, no I/O),
`application` (`Countersign`), `ports` (`Signer`, `Verifier`, `SpentTokenStore`), `adapters`
(keys, stores, framework integrations). Signers and verifiers form a strategy: HMAC and Ed25519
are interchangeable behind the same two interfaces.

## Consequences

- One direct runtime dependency per language, measured in the README table.
- The TypeScript package needs Node 22 (`node:crypto`, `Buffer`). Running on Workers or in browsers would need a Web Crypto signer; that is in the backlog.
