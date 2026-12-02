/** Stable error codes, shared with the Python package and the test vectors. */
export type ErrorCode =
  | 'invalid_call'
  | 'malformed'
  | 'unknown_key'
  | 'bad_signature'
  | 'expired'
  | 'spent'
  | 'wrong_tool'
  | 'wrong_audience';

/** Base class for every error this library raises. Map `code` to a response at the boundary. */
export abstract class CountersignError extends Error {
  abstract readonly code: ErrorCode;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** The tool call cannot be signed: bad name, or arguments that are not canonical JSON. */
export class InvalidToolCallError extends CountersignError {
  readonly code = 'invalid_call';
}

/** The token is not a Countersign token, or its payload does not parse. */
export class MalformedTokenError extends CountersignError {
  readonly code = 'malformed';
}

/** The token names a key id or algorithm this verifier does not hold. */
export class UnknownKeyError extends CountersignError {
  readonly code = 'unknown_key';
}

/** The signature does not match: the token was altered or signed with another key. */
export class BadSignatureError extends CountersignError {
  readonly code = 'bad_signature';
}

/** The token is past its expiry. */
export class TokenExpiredError extends CountersignError {
  readonly code = 'expired';
}

/** The token was already confirmed or rejected once. */
export class TokenSpentError extends CountersignError {
  readonly code = 'spent';
}

/** The token is valid but covers a different tool than the endpoint executes. */
export class ToolMismatchError extends CountersignError {
  readonly code = 'wrong_tool';
}

/** The token is bound to an approver, and the caller confirming it is someone else (or nobody). */
export class AudienceMismatchError extends CountersignError {
  readonly code = 'wrong_audience';
}
