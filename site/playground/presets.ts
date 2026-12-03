import type { ToolCall } from 'agent-tool-confirm';

export interface Preset {
  readonly id: string;
  readonly label: string;
  readonly call: ToolCall;
}

/** Destructive calls an agent might propose. The first one is filled in when the page opens. */
export const PRESETS: readonly Preset[] = [
  {
    id: 'refund',
    label: 'Refund a payment',
    call: { name: 'refund_payment', arguments: { amountCents: 4999, customerId: 'cus_1001' } },
  },
  {
    id: 'delete',
    label: 'Delete a customer',
    call: { name: 'delete_customer', arguments: { customerId: 'cus_42', hardDelete: true } },
  },
  {
    id: 'drop',
    label: 'Drop a table',
    call: { name: 'run_sql', arguments: { database: 'billing', statement: 'DROP TABLE invoices' } },
  },
  {
    id: 'wire',
    label: 'Send a wire',
    call: {
      name: 'send_wire',
      arguments: { amount: '12500.00', currency: 'EUR', iban: 'DE89370400440532013000' },
    },
  },
];
