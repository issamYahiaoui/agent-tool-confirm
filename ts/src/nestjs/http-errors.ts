import type { ErrorCode } from '../domain/errors.ts';

/** HTTP status for each error code. Shared by the NestJS guard and the example backends. */
export const HTTP_STATUS_BY_CODE: Readonly<Record<ErrorCode | 'missing_token', number>> = {
  missing_token: 401,
  malformed: 400,
  invalid_call: 400,
  unknown_key: 401,
  bad_signature: 401,
  wrong_tool: 403,
  wrong_audience: 403,
  spent: 409,
  expired: 410,
};
