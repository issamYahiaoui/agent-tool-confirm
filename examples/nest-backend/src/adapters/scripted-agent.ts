import { Injectable } from '@nestjs/common';
import type { ToolCall } from 'agent-tool-confirm';
import { AgentPort } from '../application/ports.ts';
import type { Customer } from '../domain/customer.ts';

/**
 * Deterministic stand-in for an LLM agent: alternates between a refund and a deletion
 * for the first remaining customer. No API key, no tokens spent.
 */
@Injectable()
export class ScriptedAgent extends AgentPort {
  #turn = 0;

  reset(): void {
    this.#turn = 0;
  }

  proposeNext(customers: readonly Customer[]): Promise<ToolCall | undefined> {
    return Promise.resolve(this.#next(customers));
  }

  #next(customers: readonly Customer[]): ToolCall | undefined {
    const [target] = customers;
    if (!target) return undefined;
    this.#turn += 1;
    return this.#turn % 2 === 1
      ? { name: 'refund_payment', arguments: { customerId: target.id, amountCents: 4999 } }
      : { name: 'delete_customer', arguments: { customerId: target.id } };
  }
}
