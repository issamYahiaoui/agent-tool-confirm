# 0005. No telemetry inside the library for v1

Status: accepted · 2026-12-01 · example backends instrumented in [ADR 0006](0006-example-telemetry.md)

## Context

The series standard (4.7) asks backends to emit OpenTelemetry using the GenAI semantic
conventions, pinned to release v0.1.0 of `open-telemetry/semantic-conventions-genai`, with
`execute_tool {tool}` spans for tool calls and dashboards in `ops/grafana/`.

## Decision

The library makes no network calls and has no I/O besides the spent-token store. In v1 it emits
no telemetry; signing and verifying take microseconds (see the README table). The `execute_tool`
span belongs around the tool execution in the application, which the example backends would own.
When spans are added, they will follow GenAI semantic conventions v0.1.0 (recorded here as the
pinned version) through `@opentelemetry/api` and `opentelemetry-api` as optional dependencies,
with no-op behaviour when no SDK is installed, and without recording tool arguments.

## Consequences

- No Grafana dashboard ships with v1. The example backends, the spans and an `obs` compose profile with `grafana/otel-lgtm` are the first observability item in `BACKLOG.md`.
- The library keeps one runtime dependency per language.
