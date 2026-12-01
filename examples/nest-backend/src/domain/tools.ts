import { z } from 'zod';

/** Arguments of each destructive tool the agent may propose. Validated at preview and again at execution. */
export const TOOL_ARGUMENTS = {
  delete_customer: z.strictObject({ customerId: z.string().regex(/^cus_\d+$/) }),
  refund_payment: z.strictObject({
    customerId: z.string().regex(/^cus_\d+$/),
    amountCents: z.number().int().positive().max(100_000),
  }),
} as const;

export type ToolName = keyof typeof TOOL_ARGUMENTS;

export function isToolName(name: string): name is ToolName {
  return Object.hasOwn(TOOL_ARGUMENTS, name);
}
