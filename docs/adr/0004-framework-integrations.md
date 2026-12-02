# 0004. Integrations: a NestJS guard and a FastAPI dependency

Status: accepted · 2026-12-01

## Context

Most servers that execute agent tools are NestJS or FastAPI services. The integration must make
the safe path the short one: the handler should not be able to read arguments from the request.

## Decision

- NestJS: `CountersignModule.forRoot({ countersign })` registers a guard. `@Countersigned({ tool, action })` sets route metadata and binds the guard; the guard reads `x-countersign-token`, calls `confirm` (or `reject`) with the route's tool, and stores the verified call on the request. `@CountersignedCall()` injects it. Dependencies are injected with explicit tokens, so the guard does not rely on `emitDecoratorMetadata`.
- FastAPI: `countersigned(countersign, tool=..., action=...)` returns a dependency that reads `X-Countersign-Token` and returns the `VerifiedCall`.
- Both map error codes to the same HTTP statuses (`HTTP_STATUS_BY_CODE`): 400 malformed or invalid, 401 missing, unknown key or bad signature, 403 wrong tool or wrong audience, 409 spent, 410 expired.

The NestJS module does not use `@nestjs/ai` or `@nestjs/mcp`: it guards an HTTP route that
executes an already-chosen tool and defines no agent tools of its own. An MCP adapter that wraps
destructive MCP tools in preview and confirm is in the backlog and would use `@nestjs/mcp`.

## Consequences

- A route guarded this way can only execute what a human saw.
- Who may approve is still the application's job: put authentication before the guard. Since ADR 0007 both integrations accept an audience resolver, so a token bound to an approver is refused for anyone else.
