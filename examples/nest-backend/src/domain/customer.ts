/** A customer in the demo shop. The tools the agent proposes act on these. */
export interface Customer {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly refundedCents: number;
}

export const SEED_CUSTOMERS: readonly Customer[] = [
  { id: 'cus_1001', name: 'Ada Byron', email: 'ada@example.com', refundedCents: 0 },
  { id: 'cus_1002', name: 'Alan Turing', email: 'alan@example.com', refundedCents: 0 },
  { id: 'cus_1003', name: 'Grace Hopper', email: 'grace@example.com', refundedCents: 0 },
  { id: 'cus_1004', name: 'Edsger Dijkstra', email: 'edsger@example.com', refundedCents: 0 },
];
