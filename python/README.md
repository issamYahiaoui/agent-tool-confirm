# agent-tool-confirm (Python)

✍️ Countersign for Python 3.12+: human approval for destructive agent tool calls. The model cannot change the arguments between preview and execution. Tokens are byte-identical to the TypeScript package.

```python
from agent_tool_confirm import Countersign, HmacKey, MemorySpentTokenStore, SyncCountersign
from agent_tool_confirm.sql import SqlSpentTokenStore, SyncSqlSpentTokenStore  # extra: postgres
from agent_tool_confirm.redis import RedisSpentTokenStore  # extra: redis
from agent_tool_confirm.ed25519 import Ed25519Signer  # extra: ed25519
from agent_tool_confirm.fastapi import countersigned, purge_lifespan  # extra: fastapi
from agent_tool_confirm.mcp import countersigned_tool_options, install_countersign  # extra: mcp
```

- `preview(call, audience=...)` signs `{"name", "arguments"}` into a short-lived token, optionally bound to one approver.
- `inspect(token)` verifies without spending, for rendering the approval card.
- `KeyRing.from_env()` builds `signer` and `verifiers` from the JSON key ring in `COUNTERSIGN_KEYS` (same format as the TypeScript package), for key rotation without code changes.
- `await confirm(token, tool=..., audience=...)` verifies, spends and returns the signed call; `await reject(token)` spends it without executing. A bound token refuses any other approver as `wrong_audience`.
- `SyncCountersign(signer=..., store=...)` is the same API for code that is not async (Django, Flask, scripts): `confirm` and `reject` block. Use `SyncMemorySpentTokenStore` or `SyncSqlSpentTokenStore(engine)` from `agent_tool_confirm.sql` with a SQLAlchemy `Engine`.
- `alembic upgrade countersign@head` creates the SQL stores' table, the same one the TypeScript package's drizzle-kit migration creates: add `agent_tool_confirm:migrations` to `version_locations` (extra: `alembic`).
- `RedisSpentTokenStore(redis.asyncio.Redis(...), key_prefix=...)` spends a token with one `SET NX EXAT`; Redis drops the key when the token expires. Same keys as the TypeScript store.
- `countersigned(countersign, tool=..., audience=current_user_id)` takes a FastAPI dependency that resolves the approver.
- `await countersign.purge_expired()` deletes expired spent-token records once. `FastAPI(lifespan=purge_lifespan(countersign))` does it every 300 seconds while the app runs; inside a lifespan of your own, `async with purging(countersign, every_seconds=...)`. `SyncCountersign.purge_expired()` is the blocking version for cron jobs.
- `install_countersign(mcp, countersign, audience=...)` adds a preview gate and a `confirm` tool to a FastMCP server; `@mcp.tool(**countersigned_tool_options(...))` marks a destructive tool, so a call returns a preview token and only `confirm` executes the signed call, once.

See the [repository README](../README.md) for the threat model, the HTTP integrations and the numbers.
