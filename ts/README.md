# agent-tool-confirm (TypeScript)

✍️ Countersign for Node 22: human approval for destructive agent tool calls. The model cannot change the arguments between preview and execution.

```ts
import { Countersign, HmacKey, MemorySpentTokenStore } from 'agent-tool-confirm';
import { PostgresSpentTokenStore, migrationsFolder } from 'agent-tool-confirm/drizzle';
import { CountersignModule, Countersigned, CountersignedCall } from 'agent-tool-confirm/nestjs';
```

- `preview(call)` signs `{ name, arguments }` into a short-lived token.
- `inspect(token)` verifies without spending, for rendering the approval card.
- `confirm(token, { tool })` verifies, spends and returns the signed call; `reject(token)` spends it without executing.

See the [repository README](../README.md) for the threat model, the HTTP integrations and the numbers.
