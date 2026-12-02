# 0007. Binding a token to its approver with an optional `aud`

Status: accepted · 2026-12-02

## Context

Until now anyone holding a token could confirm it. The token travels from the server to an
approval card and back, so it can leak through logs, a shared chat transcript or a forwarded
link, and it can be pasted into another user's session. Applications that know who must approve
(the account owner, the on-call engineer) want the token to refuse everyone else, without adding
a session or a pending-approval table.

## Decision

- `preview(call, { audience })` (Python: `audience=`) adds an optional `aud` string, 1 to 256 characters, to the signed payload. It is usually the approving user's id.
- `confirm` and `reject` take the presented audience. For a bound token a missing or different value fails as `wrong_audience` (HTTP 403) before the token is spent, after signature, expiry and tool checks. Comparison is exact: no case folding or normalisation.
- An unbound token ignores the presented audience. `inspect` checks the audience only when one is passed, so a backend can still render a card it is not the approver of.
- The NestJS module takes an `audience` resolver `(ExecutionContext) => string | undefined`; the FastAPI dependency takes an `audience` dependency. Both run after authentication and pass the result to `confirm` or `reject`.
- The prefix stays `ctsg1`. ADR 0001 says a layout change needs a new prefix; this one does not, because the field is optional and absent on unbound tokens, so their bytes are unchanged (the existing vectors still pass unmodified). A bound token sent to an older verifier fails closed as `malformed`, because both payload schemas reject unknown fields; it is never accepted with the audience check skipped. An explicit `"aud": null` or empty string is `malformed` in both languages.

## Consequences

- A leaked or forwarded token is useless to anyone but its approver, provided the route authenticates the approver before the guard.
- The library still does not authenticate anyone. A resolver that reads an unauthenticated header gives no protection.
- One approver per token. Several possible approvers, or roles, remain out of scope (SPEC); an application can mint one token per approver.
- New cross-language vectors cover a matching, mismatched, missing and case-differing audience, a rewritten `aud`, and a signed `null` or empty `aud`.
