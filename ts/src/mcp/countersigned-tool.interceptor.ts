import {
  Inject,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { McpExecutionContext } from '@nestjs/mcp';
import { of, type Observable } from 'rxjs';
import { Countersign } from '../application/countersign.ts';
import { canonicalJson, type JsonValue } from '../domain/canonical-json.ts';
import {
  approvedCall,
  CONFIRM_TOOL,
  COUNTERSIGN_MCP_OPTIONS,
  type CountersignMcpOptions,
} from './approval.ts';
import { previewResult } from './results.ts';

/**
 * Runs around a `@CountersignedTool()`. A call from the model never reaches the method: it is
 * signed into a preview token and the token is returned instead. The method runs only inside
 * the confirm tool, with the exact arguments the token carries.
 */
@Injectable()
export class CountersignedToolInterceptor implements NestInterceptor {
  constructor(
    @Inject(Countersign) private readonly countersign: Countersign,
    @Inject(COUNTERSIGN_MCP_OPTIONS) private readonly options: CountersignMcpOptions,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const mcp = McpExecutionContext.create(context);
    const name = mcp.getName();
    if (mcp.getKind() !== 'tool' || name === undefined) {
      throw new Error('@CountersignedTool() can only decorate an MCP tool');
    }
    const input = mcp.getInput<{ [key: string]: JsonValue } | undefined>() ?? {};
    const approved = approvedCall.getStore();
    if (approved && approved.call.name === name && sameArguments(approved.call.arguments, input)) {
      return next.handle();
    }
    const audience = await this.options.audience?.(mcp.getContext());
    const preview = await this.countersign.previewAsync(
      { name, arguments: input },
      audience === undefined ? {} : { audience },
    );
    return of(previewResult(preview, CONFIRM_TOOL));
  }
}

function sameArguments(signed: { readonly [key: string]: JsonValue }, input: { [key: string]: JsonValue }) {
  return canonicalJson(signed) === canonicalJson(input);
}
