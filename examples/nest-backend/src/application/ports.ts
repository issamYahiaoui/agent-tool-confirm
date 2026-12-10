import type { ToolCall } from 'agent-tool-confirm';
import type { Customer } from '../domain/customer.ts';

/**
 * Whatever decides which tool to call: a script by default, or a model behind an
 * OpenAI-compatible API. Throws `AgentRateLimitedError` or `AgentFailedError`.
 */
export abstract class AgentPort {
  abstract proposeNext(customers: readonly Customer[]): Promise<ToolCall | undefined>;
  abstract reset(): void;
}

export abstract class CustomerRepository {
  abstract list(): Promise<readonly Customer[]>;
  abstract delete(id: string): Promise<boolean>;
  abstract refund(id: string, amountCents: number): Promise<Customer | undefined>;
  abstract reset(): Promise<void>;
}

/** What the approval card decided, and how Countersign answered. `outcome` is `accepted` or an error code. */
export interface Decision {
  readonly action: 'confirm' | 'reject';
  readonly outcome: string;
  readonly tool?: string;
}

/** Traces tool executions and counts decisions. The OpenTelemetry adapter is a no-op without an SDK. */
export abstract class ApprovalTelemetry {
  abstract executeTool<T>(tool: string, run: () => Promise<T>): Promise<T>;
  abstract recordDecision(decision: Decision): void;
}
