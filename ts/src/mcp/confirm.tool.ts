import { Inject, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { McpRegistry, Tool, type McpContext } from '@nestjs/mcp';
import { z } from 'zod';
import { Countersign } from '../application/countersign.ts';
import { CountersignError, ToolMismatchError } from '../domain/errors.ts';
import {
  APPROVAL_META_KEY,
  approvedCall,
  CONFIRM_TOOL,
  COUNTERSIGN_MCP_OPTIONS,
  type CountersignMcpOptions,
} from './approval.ts';
import { refusalResult } from './results.ts';

const confirmInput = z.strictObject({
  token: z.string().min(1).max(16_384).describe('The token a countersigned tool returned'),
});

/** Executes a call a human approved: verifies and spends the token, then runs the signed call. */
@Injectable()
export class ConfirmTool {
  constructor(
    @Inject(Countersign) private readonly countersign: Countersign,
    @Inject(ModuleRef) private readonly moduleRef: ModuleRef,
    @Inject(COUNTERSIGN_MCP_OPTIONS) private readonly options: CountersignMcpOptions,
  ) {}

  @Tool({
    name: CONFIRM_TOOL,
    title: 'Confirm an approved tool call',
    description:
      'Executes a tool call that a human has approved. Pass the token the tool returned; the call ' +
      'runs with the arguments signed into the token, once. Call it only after the user approves.',
    inputSchema: confirmInput,
    annotations: { destructiveHint: true, readOnlyHint: false, idempotentHint: false },
  })
  async confirm({ token }: z.infer<typeof confirmInput>, context: McpContext): Promise<unknown> {
    try {
      const tool = this.wrappedTool((await this.countersign.inspectAsync(token)).call.name);
      const audience = await this.options.audience?.(context);
      const verified = await this.countersign.confirm(token, {
        tool: tool.name,
        ...(audience === undefined ? {} : { audience }),
      });
      return await approvedCall.run(verified, () =>
        tool.handler(verified.call.arguments, { ...context, name: tool.name }),
      );
    } catch (error) {
      if (error instanceof CountersignError) return refusalResult(error);
      throw error;
    }
  }

  /** Only tools declared with `@CountersignedTool()` can be confirmed. */
  private wrappedTool(name: string) {
    // McpModule is not global: read its registry from wherever the application imported it.
    const registry = this.moduleRef.get(McpRegistry, { strict: false });
    const tool = registry.tools.find((entry) => entry.name === name);
    if (!tool?.options._meta?.[APPROVAL_META_KEY]) {
      throw new ToolMismatchError(`"${name}" is not a countersigned tool on this server`);
    }
    return tool;
  }
}
