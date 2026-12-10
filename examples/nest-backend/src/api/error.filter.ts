import { Catch, HttpStatus, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import {
  AgentFailedError,
  AgentRateLimitedError,
  NothingToProposeError,
  UnsupportedToolError,
} from '../application/errors.ts';

interface ResponseLike {
  status(code: number): { json(body: unknown): void };
}

/** Maps application errors to the same `{ error, message }` shape the guard uses. */
type ApplicationError =
  NothingToProposeError | UnsupportedToolError | AgentRateLimitedError | AgentFailedError;

@Catch(NothingToProposeError, UnsupportedToolError, AgentRateLimitedError, AgentFailedError)
export class ApplicationErrorFilter implements ExceptionFilter {
  catch(exception: ApplicationError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<ResponseLike>();
    const [status, code] = statusAndCode(exception);
    response.status(status).json({ error: code, message: exception.message });
  }
}

function statusAndCode(exception: ApplicationError): [number, string] {
  if (exception instanceof NothingToProposeError) return [HttpStatus.CONFLICT, 'nothing_to_propose'];
  if (exception instanceof AgentRateLimitedError) return [HttpStatus.TOO_MANY_REQUESTS, 'rate_limited'];
  if (exception instanceof AgentFailedError) return [HttpStatus.BAD_GATEWAY, 'agent_failed'];
  return [HttpStatus.UNPROCESSABLE_ENTITY, 'unsupported_tool'];
}
