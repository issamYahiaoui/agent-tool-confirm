import { Catch, HttpStatus, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { NothingToProposeError, UnsupportedToolError } from '../application/errors.ts';

interface ResponseLike {
  status(code: number): { json(body: unknown): void };
}

/** Maps application errors to the same `{ error, message }` shape the guard uses. */
@Catch(NothingToProposeError, UnsupportedToolError)
export class ApplicationErrorFilter implements ExceptionFilter {
  catch(exception: NothingToProposeError | UnsupportedToolError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<ResponseLike>();
    const [status, code] =
      exception instanceof NothingToProposeError
        ? [HttpStatus.CONFLICT, 'nothing_to_propose']
        : [HttpStatus.UNPROCESSABLE_ENTITY, 'unsupported_tool'];
    response.status(status).json({ error: code, message: exception.message });
  }
}
