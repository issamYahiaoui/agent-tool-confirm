import { Catch, HttpException, Inject, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { HTTP_STATUS_BY_CODE } from 'agent-tool-confirm/nestjs';
import { ApprovalsService } from '../application/approvals.service.ts';

interface RequestLike {
  readonly url: string;
}

interface ResponseLike {
  status(code: number): { json(body: unknown): void };
}

/**
 * On the confirm and reject routes, counts each refusal of the Countersign guard by its error
 * code, then answers exactly as Nest would have.
 */
@Catch(HttpException)
export class RefusalFilter implements ExceptionFilter {
  constructor(@Inject(ApprovalsService) private readonly approvals: ApprovalsService) {}

  catch(exception: HttpException, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const body = exception.getResponse();
    const code = refusalCode(body);
    if (code) {
      const action = http.getRequest<RequestLike>().url.endsWith('/reject') ? 'reject' : 'confirm';
      this.approvals.recordRefusal(action, code);
    }
    http.getResponse<ResponseLike>().status(exception.getStatus()).json(body);
  }
}

function refusalCode(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null || !('error' in body)) return undefined;
  const { error } = body;
  return typeof error === 'string' && Object.hasOwn(HTTP_STATUS_BY_CODE, error) ? error : undefined;
}
