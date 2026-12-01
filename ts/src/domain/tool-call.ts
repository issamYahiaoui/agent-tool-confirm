import { z } from 'zod';
import type { JsonValue } from './canonical-json.ts';

/** Tool names: what MCP and the major SDKs accept. */
export const TOOL_NAME_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;

export const toolCallSchema = z.strictObject({
  name: z.string().regex(TOOL_NAME_PATTERN, 'tool name must match [A-Za-z0-9_.:-]{1,128}'),
  arguments: z.record(z.string(), z.json()),
});

/** A tool call exactly as the model proposed it. */
export interface ToolCall {
  readonly name: string;
  readonly arguments: { readonly [key: string]: JsonValue };
}
