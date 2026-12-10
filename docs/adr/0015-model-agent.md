# 0015. A model as the example agent, off by default

Status: accepted · 2026-12-10

## Context

The example backends propose tool calls with a scripted agent: a refund, then a deletion, for the
first customer. It shows the approval flow without a key, but not the case Countersign is for, a
model choosing the call and its arguments. A real model must not become a requirement: CI, the
compose stack and anyone cloning the repo run with no key and spend nothing.

## Decision

- A second adapter behind the existing agent port in each backend, `OpenAiCompatibleAgent`, chosen
  only when `AGENT_MODE=openai`, `AGENT_BASE_URL` and `AGENT_MODEL` are set. The scripted agent stays
  the default. The port's method became async, which the scripted agent satisfies trivially.
- One HTTP request to `{AGENT_BASE_URL}/chat/completions`, the Chat Completions shape most providers,
  gateways and local servers accept, with `tool_choice: "required"` and `parallel_tool_calls: false`.
  The base URL and key are configuration, so pointing the example at a recording proxy or another
  gateway is a config change. The request is made with the runtime's `fetch` in TypeScript and
  `httpx2` in Python; a provider SDK would add a large dependency for one call.
- The tool definitions are generated from the same Zod and Pydantic schemas that validate the
  arguments at preview and at execution. A shared fixture, `examples/fixtures/tools.json`, is checked
  by both test suites so the two backends describe the tools identically.
- The answer is validated before it reaches Countersign: Zod or Pydantic for the response shape, then
  the first tool call must name a known tool and its arguments must be JSON that matches that tool's
  schema, with no extra fields. Anything else is `502 agent_failed`, and nothing is signed.
- A per-process sliding window caps model requests (`AGENT_MAX_REQUESTS_PER_MINUTE`, default 10);
  above it, `/proposals` answers `429 rate_limited` without calling the provider. Requests time out
  after `AGENT_TIMEOUT_MS` (default 15 s).
- Each request is a `chat {model}` client span with the request and response model, finish reasons
  and token usage (GenAI semantic conventions v0.1.0, as in ADR 0006). Prompts, completions and the
  key are never recorded; a provider error is reported by HTTP status only, since error bodies can
  echo request content.

Tests serve a chat completion fixture in the provider's response format from a local stub (a Node
HTTP server, an `httpx2` mock transport), check the request the adapter sends, and cover unknown
tools, non-JSON and out-of-schema arguments, extra fields, a reply without a tool call, provider
errors, an unreachable provider, the rate limit and the span. No test needs a key or a network.

## Consequences

- The rate limit is per process and in memory. It bounds one running example, not a fleet; a shared
  deployment would need a shared limiter and a spending cap at the provider.
- The adapter covers the Chat Completions shape only. A provider with another API needs a gateway
  in front or its own adapter behind the same port.
- Customer names and ids are sent to the configured provider. They are seed data here; a real
  application decides what its agent may see.
