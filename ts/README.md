# agent-tool-confirm (TypeScript)

✍️ Countersign for Node 22, Cloudflare Workers, Deno and browsers: human approval for destructive agent tool calls. The model cannot change the arguments between preview and execution.

```ts
import { Countersign, HmacKey, MemorySpentTokenStore } from 'agent-tool-confirm';
import { WebCryptoHmacKey, WebCryptoEd25519Signer } from 'agent-tool-confirm/web'; // no Node built-ins
import { PostgresSpentTokenStore, migrationsFolder } from 'agent-tool-confirm/drizzle';
import { RedisSpentTokenStore } from 'agent-tool-confirm/redis'; // pass a node-redis client
import { CountersignModule, Countersigned, CountersignedCall } from 'agent-tool-confirm/nestjs';
import { CountersignMcpModule, CountersignedTool } from 'agent-tool-confirm/mcp';
```

- `preview(call, { audience })` signs `{ name, arguments }` into a short-lived token, optionally bound to one approver.
- `inspect(token)` verifies without spending, for rendering the approval card.
- `previewAsync` and `inspectAsync` do the same with any key, including the Web Crypto keys from `agent-tool-confirm/web` (`WebCryptoHmacKey`, `WebCryptoEd25519Signer`, `WebCryptoEd25519Verifier`), which sign asynchronously and produce the same tokens.
- `keyRingFromEnv()` builds `{ signer, verifiers }` from the JSON key ring in `COUNTERSIGN_KEYS`, for `new Countersign({ ...ring, store })`; `webKeyRingFromEnv(env)` does the same with Web Crypto keys, and `parseKeyRing(json)` only validates.
- `confirm(token, { tool, audience })` verifies, spends and returns the signed call; `reject(token)` spends it without executing. A bound token refuses any other approver as `wrong_audience`.
- `new RedisSpentTokenStore(client, { keyPrefix })` spends a token with one `SET NX EXAT`; Redis drops the key when the token expires. It takes a node-redis 5+ client or any object with the same `set` method.
- `CountersignModule.forRoot({ countersign, audience, purge })` takes a resolver that reads the approver from the request; `purge: true` (or `{ everySeconds }`) deletes expired spent-token records every 300 seconds while the app runs.
- `countersign.purgeExpired()` deletes expired spent-token records once; `schedulePurge(countersign, { everySeconds })` does it on an interval outside NestJS and returns `{ stop, runOnce }`.
- `@CountersignedTool()` replaces `@Tool()` from `@nestjs/mcp` on a destructive MCP tool: a call returns a preview token, and the `confirm` tool that `CountersignMcpModule.forRoot({ countersign, audience })` adds executes the signed call once.

See the [repository README](../README.md) for the threat model, the HTTP integrations and the numbers.
