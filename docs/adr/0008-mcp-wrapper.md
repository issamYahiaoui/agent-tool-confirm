# 0008. Wrapping destructive MCP tools: a gate and one `confirm` tool

Status: accepted · 2026-12-03

## Context

MCP-based agents call tools directly: the host forwards what the model asked for, and the tool
runs. The HTTP integrations assume the application owns the step between the model's proposal
and the execution. An MCP server does not see that step, so a destructive tool needs its own
preview and confirm, inside the MCP server, built on the frameworks people already use there:
`@nestjs/mcp` (on the official `@modelcontextprotocol/server` SDK) and FastMCP.

## Decision

- A wrapped tool keeps its name, description and input schema. A call from the model is
  validated against that schema, signed into a preview token with `preview`, and answered with
  `{ status: "pending_approval", token, call, expiresAt }`. The method does not run.
- One extra tool, `confirm({ token })`, inspects the token, checks that it names a wrapped tool on
  this server, calls `confirm` with that tool name and the resolved audience (which spends the
  token), and then runs the tool with the signed arguments.
- The gate is the framework's own extension point: a NestJS interceptor applied by
  `@CountersignedTool()` (which also applies `@Tool()`), and a FastMCP middleware on
  `tools/call`. `confirm` calls the tool back through the same pipeline (the registry's
  enhancer-wrapped handler, `FastMCP.call_tool` with middleware), so the server's guards, auth
  checks and other middleware run on the real execution too. The gate lets the call through only
  when an async-local scope set by `confirm` holds a verified call with the same tool name and
  canonically equal arguments.
- Wrapped tools are annotated `destructiveHint: true` and advertise
  `_meta["io.github.issamyahiaoui/countersign"] = { approval: "required", confirmTool: "confirm" }`.
  `confirm` refuses tokens for any tool without that marker as `wrong_tool`, so a token minted for
  an HTTP route cannot run a read-only MCP tool of the same name.
- Refusals are tool results with `isError: true`, a text of `code: message`, and structured
  content `{ status: "refused", code, message }`, using the same codes as everywhere else.
- An optional audience resolver reads the approver from the MCP call (for example the OAuth
  client id). The preview is bound to it, and `confirm` from another approver is `wrong_audience`.
- Python validates arguments with `jsonschema` against the tool's advertised schema before signing,
  because FastMCP validates only inside execution. TypeScript signs what the SDK has validated,
  with defaults applied.

## Consequences

- The approval is only as strong as the host. `confirm` is a tool, so a host that auto-approves
  destructive tools lets the model confirm its own preview. The guarantees that hold regardless are
  the ones the library always gives: the arguments cannot change, and a token works once.
- Wrapped tools have no output schema, since a call answers with a preview; the output of
  `confirm` is whatever the tool returns.
- Arguments must be plain JSON. An input schema that transforms values into dates or class
  instances cannot be signed and is refused as `invalid_call`.
- `@nestjs/mcp` is at 0.0.x; the peer range is pinned below 0.1.0 until its API settles.
- The `mcp` extra adds FastMCP and `jsonschema` in Python; `@nestjs/mcp` and
  `@modelcontextprotocol/server` are optional peers in TypeScript. The core packages keep one
  runtime dependency each.
