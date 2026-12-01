# agent-tool-confirm (Python)

✍️ Countersign for Python 3.12+: human approval for destructive agent tool calls. The model cannot change the arguments between preview and execution. Tokens are byte-identical to the TypeScript package.

```python
from agent_tool_confirm import Countersign, HmacKey, MemorySpentTokenStore
from agent_tool_confirm.sql import SqlSpentTokenStore        # extra: postgres
from agent_tool_confirm.ed25519 import Ed25519Signer         # extra: ed25519
from agent_tool_confirm.fastapi import countersigned         # extra: fastapi
```

- `preview(call)` signs `{"name", "arguments"}` into a short-lived token.
- `inspect(token)` verifies without spending, for rendering the approval card.
- `await confirm(token, tool=...)` verifies, spends and returns the signed call; `await reject(token)` spends it without executing.

See the [repository README](../README.md) for the threat model, the HTTP integrations and the numbers.
