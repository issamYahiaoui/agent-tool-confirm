import { Injectable } from '@nestjs/common';
import { CustomerRepository } from '../application/ports.ts';
import { SEED_CUSTOMERS, type Customer } from '../domain/customer.ts';

@Injectable()
export class MemoryCustomerRepository extends CustomerRepository {
  #customers = new Map<string, Customer>(SEED_CUSTOMERS.map((c) => [c.id, c]));

  list(): Promise<readonly Customer[]> {
    return Promise.resolve([...this.#customers.values()]);
  }

  delete(id: string): Promise<boolean> {
    return Promise.resolve(this.#customers.delete(id));
  }

  refund(id: string, amountCents: number): Promise<Customer | undefined> {
    const customer = this.#customers.get(id);
    if (!customer) return Promise.resolve(undefined);
    const updated = { ...customer, refundedCents: customer.refundedCents + amountCents };
    this.#customers.set(id, updated);
    return Promise.resolve(updated);
  }

  reset(): Promise<void> {
    this.#customers = new Map(SEED_CUSTOMERS.map((c) => [c.id, c]));
    return Promise.resolve();
  }
}
