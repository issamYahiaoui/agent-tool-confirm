// Entry point for runtimes without Node's built-ins: Cloudflare Workers, Deno, browsers. Nothing
// reachable from here imports `node:*` or reads `Buffer`; keys sign and verify with Web Crypto.
export { Countersign } from './application/countersign.ts';
export type {
  CountersignOptions,
  InspectOptions,
  Preview,
  PreviewOptions,
  SpendOptions,
  VerifiedCall,
} from './application/countersign.ts';
export { DEFAULT_PURGE_INTERVAL_SECONDS, schedulePurge } from './application/purge-schedule.ts';
export type { Purgeable, PurgeSchedule, PurgeScheduleOptions } from './application/purge-schedule.ts';
export { WebCryptoHmacKey } from './adapters/web-crypto-hmac-key.ts';
export { WebCryptoEd25519Signer, WebCryptoEd25519Verifier } from './adapters/web-crypto-ed25519-key.ts';
export { webKeyRingFromEnv, webKeyRingFromJson } from './adapters/web-crypto-key-ring.ts';
export type { WebKeyRing } from './adapters/web-crypto-key-ring.ts';
export { DEFAULT_KEY_RING_VARIABLE, KeyRingError, parseKeyRing } from './config/key-ring.ts';
export type { KeyRingEntry } from './config/key-ring.ts';
export { MemorySpentTokenStore } from './adapters/memory-store.ts';
export { canonicalJson } from './domain/canonical-json.ts';
export type { JsonValue } from './domain/canonical-json.ts';
export {
  AudienceMismatchError,
  BadSignatureError,
  CountersignError,
  InvalidToolCallError,
  MalformedTokenError,
  TokenExpiredError,
  TokenSpentError,
  ToolMismatchError,
  UnknownKeyError,
} from './domain/errors.ts';
export type { ErrorCode } from './domain/errors.ts';
export { TOKEN_PREFIX, decodeToken } from './domain/token.ts';
export type { Algorithm, DecodedToken, TokenPayload } from './domain/token.ts';
export type { ToolCall } from './domain/tool-call.ts';
export type { AnySigner, AnyVerifier, AsyncSigner, AsyncVerifier, Signer, Verifier } from './ports/keys.ts';
export type { SpentTokenStore } from './ports/spent-token-store.ts';
