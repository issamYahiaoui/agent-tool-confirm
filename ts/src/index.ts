export { Countersign } from './application/countersign.ts';
export type {
  CountersignOptions,
  InspectOptions,
  Preview,
  PreviewOptions,
  SpendOptions,
  VerifiedCall,
} from './application/countersign.ts';
export { HmacKey } from './adapters/hmac-key.ts';
export { Ed25519Signer, Ed25519Verifier } from './adapters/ed25519-key.ts';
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
export type { Algorithm, TokenPayload } from './domain/token.ts';
export type { ToolCall } from './domain/tool-call.ts';
export type { Signer, Verifier } from './ports/keys.ts';
export type { SpentTokenStore } from './ports/spent-token-store.ts';
