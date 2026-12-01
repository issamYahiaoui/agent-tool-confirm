import type { ToolCall } from 'agent-tool-confirm';
import type { Customer } from '../domain/customer.ts';

/** Whatever decides which tool to call: an LLM in production, a script in the demo. */
export abstract class AgentPort {
  abstract proposeNext(customers: readonly Customer[]): ToolCall | undefined;
  abstract reset(): void;
}

export abstract class CustomerRepository {
  abstract list(): Promise<readonly Customer[]>;
  abstract delete(id: string): Promise<boolean>;
  abstract refund(id: string, amountCents: number): Promise<Customer | undefined>;
  abstract reset(): Promise<void>;
}
