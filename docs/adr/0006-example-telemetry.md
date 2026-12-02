# 0006. Telemetry in the example backends, behind a port

Status: accepted · 2026-12-02

## Context

ADR 0005 kept the library free of telemetry and left the `execute_tool` span to the application.
The example backends are that application. STANDARDS 4.7 asks for traces, metrics and JSON logs with
the trace id, an `obs` compose profile with `grafana/otel-lgtm`, a dashboard in `ops/grafana/`, and
telemetry off unless the profile is up.

## Decision

- Pinned conventions: OpenTelemetry GenAI semantic conventions **v0.1.0** of `open-telemetry/semantic-conventions-genai`, `docs/gen-ai/execute-tool.md`.
- Each backend has an `ApprovalTelemetry` port with `executeTool(tool, run)` and `recordDecision({ action, outcome, tool })`. The OpenTelemetry adapter emits:
  - span `execute_tool {gen_ai.tool.name}`, kind `INTERNAL`, with `gen_ai.operation.name=execute_tool`, `gen_ai.tool.name`, `gen_ai.tool.type=function`, and `error.type` (the exception class) on failure;
  - histogram `gen_ai.execute_tool.duration` in seconds with the buckets the convention gives;
  - counter `countersign.decisions` with `countersign.action` (`confirm`, `reject`) and `countersign.outcome` (`accepted` or the Countersign error code, such as `spent`, `expired`, `bad_signature`, `missing_token`);
  - one JSON log line per decision carrying `trace_id`.
  Tool arguments and results are never recorded (`gen_ai.tool.call.arguments` is opt-in in the convention and stays off).
- Refusals happen in the guard and the dependency, before the route runs. A NestJS exception filter on the two routes and the FastAPI `HTTPException` handler read the error code from the response body and count it; the library is unchanged.
- HTTP request spans come from the maintained instrumentations: `@opentelemetry/instrumentation-http` and `-express` (preloaded with `node --import ./dist/telemetry.js`, ESM hook registered with `module.register`) and `opentelemetry-instrumentation-fastapi`. No hand-written request spans.
- Off by default. Both backends start the SDK only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set **and** its host resolves. Compose always sets it to `http://lgtm:4318`; the `lgtm` service exists only with `--profile obs`, so without the profile the name does not resolve and nothing is exported. Tests use a recording fake of the port and in-memory SDK exporters for the adapter.

## Consequences

- `docker compose --profile obs up` gives Grafana on `:3300` with the "Countersign: approvals" dashboard as home. CI brings the profile up, runs the e2e suite and runs every Prometheus query of the dashboard (`scripts/obs-check.ts`).
- The host-resolution switch is specific to compose. Elsewhere, setting the endpoint to a reachable collector turns telemetry on.
- Metric names in Prometheus follow its OTLP translation: `countersign_decisions_total`, `gen_ai_execute_tool_duration_seconds_bucket`, labels `service_name`, `countersign_outcome`. The CI check fails if that translation changes.
