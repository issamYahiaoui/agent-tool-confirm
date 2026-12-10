import { z } from 'zod';

const customerId = z
  .string()
  .regex(/^cus_\d+$/)
  .describe('Id of the customer, as listed, for example cus_1001.');

/** Arguments of each destructive tool the agent may propose. Validated at preview and again at execution. */
export const TOOL_ARGUMENTS = {
  delete_customer: z.strictObject({ customerId }),
  refund_payment: z.strictObject({
    customerId,
    amountCents: z.number().int().positive().max(100_000).describe('Amount to refund, in euro cents.'),
  }),
} as const;

export type ToolName = keyof typeof TOOL_ARGUMENTS;

export const TOOL_DESCRIPTIONS: Readonly<Record<ToolName, string>> = {
  delete_customer: 'Delete a customer and all their data. Cannot be undone.',
  refund_payment: 'Refund part of a payment to a customer. Money leaves the shop.',
};

export function isToolName(name: string): name is ToolName {
  return Object.hasOwn(TOOL_ARGUMENTS, name);
}
