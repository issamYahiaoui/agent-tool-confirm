<p align="center">
  <img src="assets/banner-light.svg#gh-light-mode-only" alt="Countersign: human approval for destructive agent tool calls" width="100%">
  <img src="assets/banner-dark.svg#gh-dark-mode-only" alt="Countersign: human approval for destructive agent tool calls" width="100%">
</p>

<p align="center"><strong><a href="https://agent-tool-confirm.mr-issam-yahiaoui.workers.dev/playground/">Try it in your browser</a></strong>: sign a tool call, approve it once, then watch tampering, replay and expiry get refused. No install, no sign-up, no key.</p>

# ✍️ Countersign

Human approval for destructive agent tool calls, as a small library: the model cannot change the arguments between preview and execution.

[![CI](https://github.com/issamYahiaoui/agent-tool-confirm/actions/workflows/ci.yml/badge.svg)](https://github.com/issamYahiaoui/agent-tool-confirm/actions/workflows/ci.yml)
![Node 22 and Python 3.12](https://img.shields.io/badge/node%2022%20%C2%B7%20python%203.12-555)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

<p align="center">
  <a href="assets/demo.mp4"><img src="assets/demo.gif" alt="The approval card: the agent proposes refund_payment for cus_1001, the human approves, the refund runs once, and sending the same token again returns 409 spent." width="820"></a>
</p>

[Still image](assets/demo.png) · [Walkthrough video, 84 s, with captions](docs/walkthrough.mp4) · Live site: [agent-tool-confirm.mr-issam-yahiaoui.workers.dev](https://agent-tool-confirm.mr-issam-yahiaoui.workers.dev) · [Playground](https://agent-tool-confirm.mr-issam-yahiaoui.workers.dev/playground/) · [API reference](https://agent-tool-confirm.mr-issam-yahiaoui.workers.dev/api/)

## Quickstart

```bash
git clone https://github.com/issamYahiaoui/agent-tool-confirm && cd agent-tool-confirm
docker compose up --build
open http://localhost:3000
```

That starts Postgres, a NestJS backend, a FastAPI backend and the Next.js approve card. Both backends share
one secret and one spent-token table, so a token minted by one is confirmed, once, by either.

### Observability

`docker compose --profile obs up --build` (or `make obs`) adds [`grafana/otel-lgtm`](https://github.com/grafana/docker-otel-lgtm) and opens Grafana on http://localhost:3300 with the [approvals dashboard](ops/grafana/countersign.json): confirms and refusals by error code for both backends, tool execution time p50 and p95, and the latest `execute_tool` traces. Without the profile the backends export nothing. Arguments are never recorded. Details in [ADR 0006](docs/adr/0006-example-telemetry.md).

### A model as the agent

By default the backends propose calls with a scripted agent: no key, no network, no tokens. To let a model choose the tool and its arguments instead, point both at any OpenAI-compatible Chat Completions API:

```bash
AGENT_MODE=openai AGENT_BASE_URL=https://api.openai.com/v1 AGENT_API_KEY=sk-... AGENT_MODEL=gpt-4.1-mini \
  docker compose up --build
```

The model's tool call is validated against the same schemas that check it at preview and at execution: an unknown tool, arguments that are not JSON or do not match, or a provider error answer `502 agent_failed`, and nothing is signed. Model requests are capped per backend process (`AGENT_MAX_REQUESTS_PER_MINUTE`, default 10; above it `/proposals` answers `429 rate_limited`). Each request is a `chat {model}` span with token usage; prompts and completions are not recorded. The customers' names and ids are sent to the provider you configure. Details in [ADR 0015](docs/adr/0015-model-agent.md).

## Use it

TypeScript (Node 22, one runtime dependency):

```ts
import { Countersign, HmacKey, MemorySpentTokenStore } from 'agent-tool-confirm';

const countersign = new Countersign({
  signer: new HmacKey({ kid: 'k1', secret: process.env.COUNTERSIGN_SECRET! }), // base64url, >= 32 bytes
  store: new MemorySpentTokenStore(), // or a Postgres or Redis store, see below
});

// 1. The model proposed a call. Sign it and show the human the preview.
const { token, call, expiresAt } = countersign.preview({
  name: 'refund_payment',
  arguments: { customerId: 'cus_1001', amountCents: 4999 },
});

// 2. The human approved. The server gets the call back from the token, once.
const verified = await countersign.confirm(token, { tool: 'refund_payment' });
await refunds.run(verified.call.arguments); // never read arguments from the request
```

To let only one person approve, bind the token to them at preview and pass the authenticated approver at confirm. Anyone else, or a request with no approver, is refused as `wrong_audience` and the token stays unspent:

```ts
const { token } = countersign.preview(call, { audience: owner.id });
const verified = await countersign.confirm(token, { tool: 'refund_payment', audience: session.userId });
```

### Workers, Deno and browsers

`agent-tool-confirm/web` needs nothing from Node: no `node:crypto`, no `Buffer`. Its keys sign and verify with Web Crypto (`crypto.subtle`), which is asynchronous, so use `previewAsync` and `inspectAsync`; `confirm` and `reject` already return promises. The tokens are byte for byte the ones `HmacKey` and `Ed25519Signer` produce, so a Worker can confirm what a Node service signed, and the reverse.

```ts
import { Countersign, MemorySpentTokenStore, WebCryptoHmacKey } from 'agent-tool-confirm/web';

const countersign = new Countersign({
  signer: new WebCryptoHmacKey({ kid: 'k1', secret: env.COUNTERSIGN_SECRET }), // base64url, >= 32 bytes
  store: new MemorySpentTokenStore(), // use a shared store in production: each isolate has its own memory
});
const { token } = await countersign.previewAsync(call);
const verified = await countersign.confirm(token, { tool: 'refund_payment' });
```

`WebCryptoEd25519Signer` and `WebCryptoEd25519Verifier` cover Ed25519; `await signer.publicKey()` gives the raw key for verifiers. On Node the main entry exports these too, and both kinds of key can sit in one `verifiers` list during a rotation. The sync `preview` and `inspect` refuse a Web Crypto key with a message that names the async method. CI runs the shared vectors through these keys under Node and inside `workerd`, the Workers runtime, through Miniflare.

Python (3.12+, one runtime dependency):

```python
from agent_tool_confirm import Countersign, HmacKey, MemorySpentTokenStore

countersign = Countersign(signer=HmacKey(kid="k1", secret=secret), store=MemorySpentTokenStore())
preview = countersign.preview({"name": "refund_payment", "arguments": {"customerId": "cus_1001", "amountCents": 4999}})
verified = await countersign.confirm(preview.token, tool="refund_payment")
```

### Django, Flask and other sync code

`SyncCountersign` takes the same options and makes the same tokens, with a blocking `confirm` and `reject`. Give it a sync store: `SyncMemorySpentTokenStore` for one process, or `SyncSqlSpentTokenStore` on a SQLAlchemy `Engine`, which writes the same table as the async and TypeScript stores.

```python
from sqlalchemy import create_engine
from agent_tool_confirm import HmacKey, SyncCountersign
from agent_tool_confirm.sql import SyncSqlSpentTokenStore  # extra: postgres

store = SyncSqlSpentTokenStore(create_engine("postgresql+psycopg://app@db/app"))
countersign = SyncCountersign(signer=HmacKey(kid="k1", secret=secret), store=store)

@app.post("/refunds/confirm")  # Flask
def confirm_refund():
    verified = countersign.confirm(request.headers["X-Countersign-Token"], tool="refund_payment")
    return refunds.run(verified.call.arguments)
```

A token previewed by `Countersign` confirms through `SyncCountersign`, and the reverse, when both share keys and a store. There is no sync Redis store yet. ([ADR 0016](docs/adr/0016-sync-python-api.md))

### Keys from configuration and rotation

Put the keys in one environment variable, `COUNTERSIGN_KEYS`, as a JSON key ring. Exactly one key is `active`: it signs new tokens. The others are only accepted when verifying. Key material is unpadded base64url; an HMAC secret is at least 32 bytes, an Ed25519 key a raw 32-byte `seed` (to sign) or `publicKey` (to verify only). The same JSON works in both languages.

```json
[
  { "kid": "2026-12", "alg": "HS256", "secret": "<new secret>", "active": true },
  { "kid": "2026-11", "alg": "HS256", "secret": "<previous secret>" }
]
```

```ts
import { Countersign, keyRingFromEnv } from 'agent-tool-confirm'; // webKeyRingFromEnv(env) on Workers
const countersign = new Countersign({ ...keyRingFromEnv(), store });
```

```python
from agent_tool_confirm import Countersign, KeyRing

keys = KeyRing.from_env()
countersign = Countersign(signer=keys.signer, verifiers=keys.verifiers, store=store)
```

To rotate: deploy with the new key added as `active` and the old one kept; wait at least the token TTL (300 seconds by default) so every pending approval is either used or expired; deploy again without the old key. Tokens signed with a removed key are refused as `unknown_key`. A ring that does not parse, has no active key or two, repeats a key id, or holds a secret that is too short fails at startup with the key id and without the key material. ([ADR 0012](docs/adr/0012-key-ring-config.md))

### Spent-token stores

`confirm` needs one shared store once more than one process confirms tokens. Pick the one your stack already runs:

| Store | Import | One confirm costs | Expired records |
|---|---|---|---|
| Memory | `MemorySpentTokenStore` (or `SyncMemorySpentTokenStore` in Python) from the main package | a map lookup | `countersign.purgeExpired()`, or on a schedule (below) |
| Postgres | `PostgresSpentTokenStore` from `agent-tool-confirm/drizzle`, `SqlSpentTokenStore` (or `SyncSqlSpentTokenStore`) from `agent_tool_confirm.sql` | one `INSERT … ON CONFLICT DO NOTHING` | `countersign.purgeExpired()`, or on a schedule (below) |
| Redis or Valkey | `RedisSpentTokenStore` from `agent-tool-confirm/redis`, and from `agent_tool_confirm.redis` | one `SET <prefix><jti> 1 NX EXAT <exp>` | Redis deletes them itself |

```ts
import { createClient } from 'redis'; // node-redis 5 or later; the package itself depends on no client
import { RedisSpentTokenStore } from 'agent-tool-confirm/redis';

const redis = await createClient({ url: process.env.REDIS_URL }).connect();
const store = new RedisSpentTokenStore(redis); // keys are countersign:spent:<jti>; change with { keyPrefix }
```

The store calls a single method, `set(key, value, { condition: 'NX', expiration: { type: 'EXAT', value } })`, and treats `'OK'` as the first use. A node-redis client or cluster fits as is; for ioredis pass `{ set: (key, value, o) => redis.set(key, value, 'EXAT', o.expiration.value, 'NX') }`.

```python
from redis.asyncio import Redis
from agent_tool_confirm.redis import RedisSpentTokenStore  # extra: redis

store = RedisSpentTokenStore(Redis.from_url(os.environ["REDIS_URL"]))
```

#### Purging expired records

A spent record only matters until its token expires, so the memory and SQL stores can drop it after that. `countersign.purgeExpired()` (`await countersign.purge_expired()` in Python) deletes every record whose token expired, leeway included, by the instance's own clock, and returns how many it removed. To run it on an interval while the app is up:

```ts
CountersignModule.forRoot({ countersign, purge: true }); // NestJS: every 300 s; or { everySeconds: 60 }
const schedule = schedulePurge(countersign, { everySeconds: 300 }); // anywhere else; schedule.stop()
```

```python
from agent_tool_confirm import purging
from agent_tool_confirm.fastapi import purge_lifespan

app = FastAPI(lifespan=purge_lifespan(countersign))  # every 300 s; every_seconds=60 to change it
# Already have a lifespan? Wrap its yield: `async with purging(countersign): yield`
```

The default interval is 300 seconds, the default token lifetime, so the table holds about two lifetimes of rows at most. One purge runs at a time; a failed one is logged (NestJS `Logger`, Python `agent_tool_confirm` logger) and the next interval tries again. The timer does not keep a Node process alive. Purging is off unless you ask for it, and the Redis store does not need it. With several replicas each one purges; the delete is idempotent, so that only costs a query. Code that is not async calls `SyncCountersign.purge_expired()` from cron or a task scheduler. ([ADR 0019](docs/adr/0019-scheduled-purge.md))

Both languages use the same key prefix, so a TypeScript and a Python service can share one Redis the way they share one Postgres table. Redis removes a key at the token's expiry plus `leewaySeconds`, measured on the Redis server's clock: keep it in sync with the application servers, or raise the leeway by the drift you expect. With persistence off, a Redis restart forgets which unexpired tokens were spent. ([ADR 0014](docs/adr/0014-redis-store.md))

#### Creating the Postgres table

TypeScript projects apply the drizzle-kit migration in [`ts/migrations/`](ts/migrations/) (`migrate(db, { migrationsFolder })` with `migrationsFolder` from `agent-tool-confirm/drizzle`). Python projects that already use Alembic get the same table from a revision shipped in the package (extra: `alembic`). It lives on its own branch, `countersign`, so it never mixes with your revisions. Add the package's folder to `version_locations` in `alembic.ini`:

```ini
path_separator = space
version_locations = %(here)s/alembic/versions agent_tool_confirm:migrations
```

Then `alembic upgrade heads` applies yours and this one, or `alembic upgrade countersign@head` only this one. If the table already exists (made by drizzle-kit or `create_table()`), run `alembic stamp countersign@head` once instead. Either way the table, columns and index are the same, so a TypeScript and a Python service can share it whichever tool created it; CI applies the Alembic revision to an empty Postgres database and runs the TypeScript store's tests on it. ([ADR 0017](docs/adr/0017-alembic-revision.md))

### HTTP integrations

NestJS guard and FastAPI dependency: the handler receives the verified call and never reads tool arguments from the request.

```ts
@Post('refunds/confirm')
@Countersigned({ tool: 'refund_payment' }) // token in the x-countersign-token header
confirm(@CountersignedCall() verified: VerifiedCall) {
  return this.refunds.run(verified.call.arguments);
}
```

```python
@app.post("/refunds/confirm")
async def confirm(verified: Annotated[VerifiedCall, Depends(countersigned(countersign, tool="refund_payment"))]):
    return await refunds.run(verified.call.arguments)
```

Both take an audience resolver that runs after your authentication: `CountersignModule.forRoot({ countersign, audience: (ctx) => ctx.switchToHttp().getRequest().user?.id })` in NestJS, `countersigned(countersign, tool=..., audience=current_user_id)` in FastAPI, where `current_user_id` is any dependency returning the user id or `None`.

### MCP servers

An MCP host sends whatever the model asks for straight to the tool. Wrap a destructive MCP tool and a call from the model returns a preview token instead of executing; a separate `confirm` tool executes the signed call, once. Both are annotated `destructiveHint: true`, so hosts that ask the user before destructive tools show the approval step.

NestJS with [`@nestjs/mcp`](https://www.npmjs.com/package/@nestjs/mcp):

```ts
import { CountersignMcpModule, CountersignedTool } from 'agent-tool-confirm/mcp';

@Injectable()
class CustomerTools {
  @CountersignedTool({ description: 'Delete a customer', inputSchema: z.object({ customerId: z.string() }) })
  deleteCustomer({ customerId }: { customerId: string }) {
    return this.customers.delete(customerId); // runs only inside `confirm`
  }
}

@Module({
  imports: [
    McpModule.forRoot({ name: 'customers', version: '1.0.0' }),
    CountersignMcpModule.forRoot({ countersign, audience: (ctx) => ctx.authInfo?.clientId }),
  ],
  providers: [CustomerTools],
})
class AppModule {}
```

Python with [FastMCP](https://gofastmcp.com):

```python
from agent_tool_confirm.mcp import countersigned_tool_options, install_countersign

mcp = FastMCP("customers")
install_countersign(mcp, countersign)  # adds the gate and the `confirm` tool

@mcp.tool(**countersigned_tool_options(description="Delete a customer"))
async def delete_customer(customer_id: str) -> dict[str, str]:
    return await customers.delete(customer_id)  # runs only inside `confirm`
```

The model calls `delete_customer` and gets `{ "status": "pending_approval", "token": "ctsg1...", "call": {...} }`. After the user approves, it calls `confirm` with the token. A refused confirm is a tool error whose structured content carries the error code below (`spent` for a replay, `bad_signature` for altered arguments). Only tools declared this way can be confirmed. Arguments are signed after schema validation: with defaults applied in TypeScript, as sent in Python.

> [!WARNING]
> The `confirm` tool is callable by the model. The approval is only as strong as the host's prompt before destructive tools: if the host auto-approves them, the model can confirm its own call. What still holds is that the arguments cannot change and a token works once.

| Error code | Meaning | HTTP status in the integrations |
|---|---|---|
| `malformed` | not a Countersign token, or the payload does not parse | 400 |
| `invalid_call` | `preview` refused the call: bad name, or arguments that are not plain JSON | 400 |
| `unknown_key` | key id or algorithm not held by this verifier | 401 |
| `bad_signature` | the token was altered or signed with another key | 401 |
| `wrong_tool` | valid token for another tool; left unspent | 403 |
| `wrong_audience` | token bound to another approver, or no approver given; left unspent | 403 |
| `spent` | already confirmed or rejected | 409 |
| `expired` | past `exp` (default TTL 300 s, at most one day) | 410 |

Install from this repository for now: `pnpm add ./ts` or `uv add ./python`. Registry publishing is configured but switched off for now.

## Headline number

<!-- HEADLINE:START -->Signing and then confirming a tool call costs 19.7 µs p50 in Node and 91.86 µs in CPython with HMAC-SHA256 and the in-memory store; a token for a four-argument call is 365 bytes.<!-- HEADLINE:END --> Reproduce with `make bench`, which writes the raw samples to [`bench/results/`](bench/results/). The full table is below.

## By the numbers

<!-- NUMBERS:START -->
| What | TypeScript | Python | How it was measured |
|---|---|---|---|
| Library source | 1355 lines | 1094 lines | `scc` code lines in `ts/src`, `python/src` |
| Tests | 1599 lines, 203 tests | 1238 lines, 198 tests | `scc`; Vitest and pytest reports |
| Example app | 2963 lines | | NestJS and FastAPI backends and the Next.js card, `scc` on `examples/` |
| Line coverage | 98.12% | 98.31% | V8 coverage; coverage.py |
| Test suite wall time | 3.51 s | 5.88 s | whole suite incl. PGlite / SQLite stores |
| Direct runtime dependencies | 1 (zod) | 1 (pydantic) | `dependencies` in package.json / pyproject.toml; extras are optional |
| Package size | 41.2 KB packed | 27.5 KB wheel | `npm pack --dry-run`; `uv build --wheel` |
| Token size (HMAC / Ed25519) | 365 / 408 bytes | 365 / 408 bytes | refund call with 4 arguments |
| Sign, HMAC (p50 / p95) | 17.29 / 34.66 µs | 62.65 / 94.06 µs | `preview()`, 1000 runs after warm-up |
| Verify, HMAC (p50 / p95) | 9.81 / 18.47 µs | 12.77 / 19.01 µs | `inspect()`: signature, expiry, schema |
| Preview + confirm, HMAC (p50 / p95) | 19.7 / 43.74 µs | 91.86 / 129.84 µs | with the in-memory spent store |
| Sign / verify, Ed25519 (p50) | 56.28 / 136.05 µs | 113.9 / 140.49 µs | node:crypto; `cryptography` |

Measured on Intel(R) Xeon(R) Processor @ 2.10GHz (4 vCPU), Node v22.23.5 and CPython 3.12.3, commit `7eda2fa`, 2026-12-04. Size and test rows: commit `142296f`, 2026-12-16. Raw samples: [`bench/results/`](bench/results/). Regenerate with `make stats bench`.
<!-- NUMBERS:END -->

## How it works

```mermaid
sequenceDiagram
  participant M as Model / agent loop
  participant S as Your server + Countersign
  participant H as Human
  participant DB as Spent-token store
  M->>S: proposes refund_payment {customerId, amountCents}
  S->>S: preview(): sign canonical JSON of the call (HMAC or Ed25519), exp = now + TTL
  S->>H: approval card: tool, arguments, token
  H->>S: Approve (sends only the token)
  S->>S: confirm(): verify key id, signature, expiry, tool name, approver
  S->>DB: markSpent(jti) — atomic insert
  DB-->>S: first use
  S->>S: execute the call stored in the token
```

A token is `ctsg1.<payload>.<signature>`. The payload is canonical JSON (keys sorted by UTF-16 code units, ECMAScript number formatting, no whitespace) holding the version, algorithm, key id, a random 128-bit token id, issue and expiry times, the approver it is bound to when there is one, and the call. The TypeScript and Python packages produce byte-identical tokens; [`spec/vectors.json`](spec/vectors.json) pins that, and both test suites check it, including 400 sampled floating-point numbers. On top of the fixed vectors, every test run draws 10,000 fresh random JSON values with [fast-check](https://fast-check.dev/): strings across the whole Unicode range, keys that sort differently in UTF-16 than by code point, numbers of every magnitude and nesting up to the 32-level limit. The TypeScript package writes them with their canonical bytes, and the Python suite must produce the same bytes for each one. A failure prints the seed; `CANONICAL_SEED=<seed> make canonical-cases` reproduces it ([ADR 0013](docs/adr/0013-generated-canonical-json-cases.md)).

The only state is the set of spent token ids, behind a `SpentTokenStore` port: in memory, Postgres through Drizzle (TypeScript) or SQLAlchemy (Python), sharing one table, created by the drizzle-kit migration in [`ts/migrations/`](ts/migrations/) or the equivalent Alembic revision, or Redis with one `SET NX` per confirm. There is no session and no pending-approval table: the token is the pending approval.

## Threat model

What it prevents:

- **Argument swap.** Between preview and execution the model, a prompt injection, or a tampered client changes `amountCents` or `customerId`. The server executes only what is inside the signed token, so any change fails as `bad_signature`.
- **Replay.** The same approval used twice, by a retrying agent or a copied request. The first `confirm` (or `reject`) spends the token id atomically; every later use fails as `spent`, across processes when the store is Postgres or Redis.
- **Stale approval.** A token approved hours later, after the context changed. Tokens expire (default 5 minutes).
- **Approval reuse across tools.** A token for `refund_payment` sent to the `delete_customer` endpoint. Passing `tool` to `confirm` (the integrations do) refuses it as `wrong_tool` without spending it.
- **A leaked or forwarded token.** A token copied from a log, a transcript or another user's screen. Bind it to its approver with `audience` at preview; `confirm` from anyone else fails as `wrong_audience` without spending it.
- **Algorithm confusion and unknown keys.** The algorithm is fixed per key id on the server; a token claiming another algorithm, or an unknown key id, fails before any signature check.

What it does not do:

- **It does not authenticate the approver.** An unbound token can be confirmed by anyone holding it, and a bound one trusts whatever audience your route passes in. Authenticate the approver in your own route, before the guard, and resolve the audience from that.
- **It does not judge whether the call is a good idea.** It guarantees that what was shown is what runs, nothing more. A human who approves a bad call gets that call.
- **It does not protect the key.** Anyone with the HMAC secret can mint tokens. Keep it server-side; use Ed25519 if some services should verify without being able to sign.
- **It does not hide arguments.** The payload is signed, not encrypted. Do not put secrets in tool arguments.
- **It does not make execution exactly-once.** A token is spent before the tool runs. If the tool then fails, the approval is used up and the agent must ask again; make tools idempotent where retries matter.
- **The in-memory store only covers one process.** Behind a load balancer, use the Postgres or Redis store.
- **It does not make an MCP host ask the user.** The `confirm` tool is a tool like any other. If the host lets the model call destructive tools without a prompt, the model can confirm its own preview.

## Design decisions and tradeoffs

- **Own token format, not JWT.** Seven fixed fields and one optional, an algorithm bound to the key id, and canonical JSON so two languages sign identical bytes. A JWT library would add a dependency and the `alg` header problem without adding anything needed here. ([ADR 0001](docs/adr/0001-token-format.md))
- **Single use through one atomic insert.** `INSERT … ON CONFLICT DO NOTHING` (Drizzle) or a primary-key violation (SQLAlchemy) decides the winner; no locks, no read-then-write. ([ADR 0002](docs/adr/0002-spent-token-store.md))
- **Redis through one `SET NX EXAT`, with no client dependency.** The first `SET` wins and Redis expires the key at the token's expiry, so nothing needs purging. The TypeScript store takes any object with node-redis's `set` signature rather than importing a client. ([ADR 0014](docs/adr/0014-redis-store.md))
- **Schema validation, platform crypto.** Zod and Pydantic validate every token payload and call; HMAC and Ed25519 come from `node:crypto` or Web Crypto, the Python standard library and the optional `cryptography` extra. ([ADR 0003](docs/adr/0003-validation-and-dependencies.md))
- **Web Crypto beside `node:crypto`, not instead of it.** The core imports nothing from Node and uses a native `Buffer` only when the runtime has one; Web Crypto keys add `previewAsync` and `inspectAsync` and leave the sync `preview` and `inspect` as they were, so existing callers change nothing. ([ADR 0011](docs/adr/0011-web-crypto-keys.md))
- **Keys from one JSON variable, the same in both languages.** One active signing key, older keys verify only; validated with Zod and Pydantic, and built by the existing key classes so `Countersign` itself is unchanged. ([ADR 0012](docs/adr/0012-key-ring-config.md))
- **A sync Python API that shares every check.** `SyncCountersign` and `Countersign` inherit preview, verification and refusals from one base class and differ only in how they call the store, so a Django or Flask app gets the same refusals without an event loop. ([ADR 0016](docs/adr/0016-sync-python-api.md))
- **Integrations are thin adapters.** The guard and the dependency read a header, call `confirm` with the route's tool, and map error codes to HTTP statuses. ([ADR 0004](docs/adr/0004-framework-integrations.md))
- **MCP: a gate in front of the tool and one `confirm` tool.** The wrapped tool keeps its name and schema, so the model's call is the call that gets signed; an interceptor (NestJS) or middleware (FastMCP) answers it with a preview, and the method runs only inside `confirm`, through the server's own guards and middleware. ([ADR 0008](docs/adr/0008-mcp-wrapper.md))
- **One optional approver per token, same format version.** `aud` is absent on unbound tokens, so their bytes did not change; a bound token sent to an older verifier fails closed as `malformed`. ([ADR 0007](docs/adr/0007-audience-binding.md))
- **The playground is the package, not a rewrite.** The page bundles the package's `web` entry point with no shims, keeps all state in the page, and makes no requests. The shared vectors run through that bundle in CI. ([ADR 0009](docs/adr/0009-browser-playground.md))
- **Every page looks the same and does not rely on colour.** The site, the playground and the example share one set of black, white and grey tokens plus one violet accent on the primary button, the current nav item and the focus ring, dark by default, with states shown as a shape and a word. A test fails on any other colour with a hue. ([ADR 0010](docs/adr/0010-monochrome-pages.md))
- **A model in the example only when asked for.** The scripted agent is the default; a second adapter behind the same port calls any OpenAI-compatible Chat Completions API with plain `fetch` or `httpx2`, generates its tool definitions from the argument schemas, validates the answer before anything is signed, and is rate limited per process. ([ADR 0015](docs/adr/0015-model-agent.md))
- **No telemetry in the library; the example shows where it goes.** The library has no I/O besides the store. The example backends wrap each approved execution in an `execute_tool {tool}` span (GenAI semantic conventions v0.1.0) and count decisions by outcome, refusals included by error code. ([ADR 0005](docs/adr/0005-observability-scope.md), [ADR 0006](docs/adr/0006-example-telemetry.md))

## When not to use this

- Your agent runs inside one SDK's loop and you never leave it. [Vercel AI SDK `toolApproval`](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling), [OpenAI Agents SDK `needs_approval`](https://openai.github.io/openai-agents-python/human_in_the_loop/) or [LangGraph `interrupt()`](https://github.com/langchain-ai/langgraph) are already there and know that loop's state.
- You need approval workflows: multiple approvers, roles, escalation, notifications or an audit UI. That is a product; this is a building block.
- You need exactly-once execution of the tool itself. Countersign makes the approval single-use; the side effect still needs idempotency.
- The tool is reversible and cheap. Confirmation fatigue is a real cost; ask for approval where a mistake hurts.

## Comparison

| | Countersign | AI SDK `toolApproval` | OpenAI Agents SDK `needs_approval` | LangGraph `interrupt()` |
|---|---|---|---|---|
| Where approval state lives | in a signed token; spent ids in a store | the message history of the run | serialised `RunState` | the graph checkpoint |
| Works across SDKs and services | yes, any HTTP boundary | AI SDK only | Agents SDK only | LangGraph only |
| Arguments bound to the approval | signed; any change is rejected | the pending tool call in the run | the pending tool call in the run state | whatever the node resumes with |
| Single use enforced | yes, atomic store | by the run loop | by the run loop | by the checkpoint |
| Languages | TypeScript and Python, same tokens | TypeScript | Python and TypeScript (separate SDKs) | Python and TypeScript |

The SDK features are the better choice inside their own loop. Countersign is for the case where the preview and the execution happen in different requests, processes or languages, and the server must not trust what comes back.

## Deployment

CI deploys a static site with these docs, the demo, the walkthrough video, the latest benchmark table, the playground and the API reference to Cloudflare Workers (static assets) at <https://agent-tool-confirm.mr-issam-yahiaoui.workers.dev> after every release, then smoke-tests the live URL and drives the live playground with its Playwright suite. The job skips with a notice when `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are not set. Config: [`site/wrangler.jsonc`](site/wrangler.jsonc).

### Playground

[`/playground/`](https://agent-tool-confirm.mr-issam-yahiaoui.workers.dev/playground/) runs the real TypeScript package in the page: esbuild bundles its `agent-tool-confirm/web` entry point as it is, and the key signs with the browser's Web Crypto. The HMAC key is generated in the page, the spent-token store is the in-memory one, and the clock can be moved forward to show expiry. The tools themselves are simulated. The page makes no network requests, and its content security policy (`connect-src 'none'`) enforces that, so nothing typed leaves the browser. The bundle runs the shared cross-language vectors, Ed25519 included, in CI. Locally: `make playground`, then open http://localhost:4173/playground/. Details in [ADR 0009](docs/adr/0009-browser-playground.md).

### API reference

[`/api/`](https://agent-tool-confirm.mr-issam-yahiaoui.workers.dev/api/) lists every public export of both packages, one page per import path: TypeDoc (with its Markdown plugin) for the six TypeScript entry points, pdoc for the six public Python modules. Both are rebuilt from the released source on every deploy, rendered into the site's own layout, and link each declaration to its source at the release tag. The build fails if TypeDoc warns, for example about a type that appears in a public signature but is not exported. The smoke test fetches one page per language from the live site. Locally: `make install`, then `make playground` and open http://localhost:4173/api/. Details in [ADR 0018](docs/adr/0018-api-reference.md).

## Development

`make install`, then `make lint typecheck test`. `make stats bench` regenerates the numbers, `make demo` re-records the demo from a running `make dev` stack, `make vectors` regenerates the cross-language vectors, and `make canonical-cases` draws new random values for the cross-language canonical JSON check (`make test` does this first). With `DATABASE_URL` pointing at a Postgres server, `make alembic-check` applies the Alembic revision to a fresh database and runs the TypeScript store against it. Commits follow Conventional Commits; merging to `main` cuts a release with [`CHANGELOG.md`](CHANGELOG.md).

## Roadmap

Planned work is tracked in [GitHub issues](https://github.com/issamYahiaoui/agent-tool-confirm/issues).

## License

MIT, see [LICENSE](LICENSE).

<!-- SERIES:START -->
## Part of a series

Small, measured pieces of the agent stack. Each works alone and plugs into the next.

| | Repo | What it is |
|---|---|---|
| 📼 Tape | [`llm-replay-proxy`](https://github.com/issamYahiaoui/llm-replay-proxy) | Record real LLM API traffic once, replay it byte for byte in tests, in any language. |
| 🧰 Once | [`tool-once`](https://github.com/issamYahiaoui/tool-once) | Define an agent tool once in TypeScript; use it in every SDK and over MCP. |
| 🤺 Shootout | [`agent-harness-shootout`](https://github.com/issamYahiaoui/agent-harness-shootout) | The same ten agent tasks run through five harnesses, with trajectories, tokens, latency and success side by side. |
| 👣 Trail | [`agent-trajectory-evals`](https://github.com/issamYahiaoui/agent-trajectory-evals) | pytest assertions for what an agent did, not just what it said, with the score change posted on every pull request. |
| 📒 Ledger | [`agent-memory-ledger`](https://github.com/issamYahiaoui/agent-memory-ledger) | A memory service for agents where every write records why it happened and every recall shows its score. |
| 🎧 Callsift | [`callsift`](https://github.com/issamYahiaoui/callsift) | Classify call recordings into a strict QA schema using several engines fused by deterministic rules, with reproducible evals. |
| 🚧 Gatekeeper | [`rag-pr-gate`](https://github.com/issamYahiaoui/rag-pr-gate) | A RAG service where no retrieval change merges without its effect on recall and citation correctness showing up on the pull request. |
| **✍️ Countersign** | [`agent-tool-confirm`](https://github.com/issamYahiaoui/agent-tool-confirm) | Human approval for destructive agent tool calls, as a small library: the model cannot change the arguments between preview and execution. |
| ⏱️ Stopwatch | [`voice-latency-bench`](https://github.com/issamYahiaoui/voice-latency-bench) | How much latency does your voice agent framework add, and how do Arabic and English compare? |
| 📞 Caller | [`voice-agent-evals`](https://github.com/issamYahiaoui/voice-agent-evals) | Regression tests for voice agents with pre-recorded callers, so the same call is placed the same way every time. |
| 🔦 Beacon | [`agent-observability-grafana`](https://github.com/issamYahiaoui/agent-observability-grafana) | One Grafana stack for agents built on any SDK: collector rules that normalise each SDK's telemetry to the OpenTelemetry GenAI conventions, and dashboards built only on those names. |
| ✂️ Tailor | [`llm-context-fit`](https://github.com/issamYahiaoui/llm-context-fit) | Fit a conversation into a token budget without breaking it: tool results are cut by whole records, stay valid JSON, and say how much was removed. |
| 🧹 Thrift | [`prompt-cache-lint`](https://github.com/issamYahiaoui/prompt-cache-lint) | Find what breaks your prompt cache, offline, in CI, and put a price on it. |
| ⚖️ Verdict | [`llm-decide`](https://github.com/issamYahiaoui/llm-decide) | Ask a model a typed question and get probabilities, not prose. |
| 🚪 Open Door | [`ai-crawl-readiness`](https://github.com/issamYahiaoui/ai-crawl-readiness) | Can AI crawlers and answer engines actually read your site? One binary, one score, with evidence. |
| 🧱 Stack | [`agent-stack`](https://github.com/issamYahiaoui/agent-stack) | The whole series running together from one compose file. |
<!-- SERIES:END -->
