import { UseInterceptors, applyDecorators } from '@nestjs/common';
import { Tool, type ToolOptions } from '@nestjs/mcp';
import { APPROVAL_META_KEY, CONFIRM_TOOL } from './approval.ts';
import { CountersignedToolInterceptor } from './countersigned-tool.interceptor.ts';

/**
 * `@Tool()` for a destructive tool that needs a human to approve each call. Calling it returns a
 * preview token and executes nothing; the `confirm` tool executes the signed call, once.
 *
 * The arguments must be JSON (no transforms to dates or class instances in `inputSchema`), and
 * the tool takes no `outputSchema`, since a call answers with a preview rather than the output.
 */
export function CountersignedTool(options: Omit<ToolOptions, 'outputSchema'> = {}): MethodDecorator {
  return applyDecorators(
    Tool({
      ...options,
      annotations: { destructiveHint: true, ...options.annotations, readOnlyHint: false },
      _meta: { ...options._meta, [APPROVAL_META_KEY]: { approval: 'required', confirmTool: CONFIRM_TOOL } },
    }),
    UseInterceptors(CountersignedToolInterceptor),
  );
}
