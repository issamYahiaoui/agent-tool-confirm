# Spec: agent-tool-confirm

Read `STANDARDS.md` first; it applies to everything here.

## `agent-tool-confirm` — ✍️ Countersign

**Pitch.** Human approval for destructive agent tool calls, as a small library: the model cannot change the arguments between preview and execution.

**Why it exists.** Approval exists today as self-hosted servers or inside one SDK's own run
loop. There is no dependency-free library in both languages. Two of the private codebases
reviewed for this plan built this by hand.

**Stack.** TypeScript and Python libraries with the same API; a NestJS guard and a FastAPI dependency as integrations.

**Scope.**
- `preview(call)` returns a short-lived token with the exact arguments signed in (HMAC; Ed25519 optional).
- `confirm(token)` verifies the signature and expiry, checks the token is unspent, and returns the stored call for the server to execute. The model never resubmits arguments.
- Spent-token store behind a port: in-memory and Postgres. This is the only state; there is no session.
- Integrations: NestJS guard and decorator, FastAPI dependency.
- Example: a Next.js approve or reject card driving a NestJS backend and a FastAPI backend.

**Out of scope.** Approval workflows, roles, notifications, a hosted service.

**Acceptance.**
- Tests in both languages for tampered arguments, expired token, replayed token, wrong key.
- A token produced by one language verifies in the other (cross-language test vectors).
- README includes a short threat model: what this prevents and what it does not.

**Milestones**
- [ ] M1 TypeScript core: sign, verify, single-use store port, tests, CI
- [ ] M2 Python core with shared cross-language test vectors
- [ ] M3 NestJS guard and FastAPI dependency; Postgres store
- [ ] M4 Example app with the approve card
- [ ] M5 Threat model, README, logo and banner, ADRs
