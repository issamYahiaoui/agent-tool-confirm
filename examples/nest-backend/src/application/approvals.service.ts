import { Inject, Injectable } from '@nestjs/common';
import { Countersign, type Preview, type ToolCall, type VerifiedCall } from 'agent-tool-confirm';
import type { Customer } from '../domain/customer.ts';
import { TOOL_ARGUMENTS, isToolName } from '../domain/tools.ts';
import { NothingToProposeError, UnsupportedToolError } from './errors.ts';
import { AgentPort, ApprovalTelemetry, CustomerRepository, type Decision } from './ports.ts';

export interface ExecutionResult {
  readonly executed: ToolCall;
  readonly outcome: string;
}

/** Use cases: ask the agent for a proposal, execute an approved call. */
@Injectable()
export class ApprovalsService {
  constructor(
    @Inject(Countersign) private readonly countersign: Countersign,
    @Inject(AgentPort) private readonly agent: AgentPort,
    @Inject(CustomerRepository) private readonly customers: CustomerRepository,
    @Inject(ApprovalTelemetry) private readonly telemetry: ApprovalTelemetry,
  ) {}

  async propose(): Promise<Preview> {
    const call = await this.agent.proposeNext(await this.customers.list());
    if (!call) throw new NothingToProposeError('no customers left; reset the demo');
    validateArguments(call);
    return this.countersign.preview(call);
  }

  /** The token was confirmed: count the decision, then execute the signed call inside its span. */
  async execute({ call }: VerifiedCall): Promise<ExecutionResult> {
    this.telemetry.recordDecision({ action: 'confirm', outcome: 'accepted', tool: call.name });
    const outcome = await this.telemetry.executeTool(call.name, () => this.#run(call));
    return { executed: call, outcome };
  }

  /** The token was spent by a rejection; nothing executes. */
  reject({ call }: VerifiedCall): ToolCall {
    this.telemetry.recordDecision({ action: 'reject', outcome: 'accepted', tool: call.name });
    return call;
  }

  /** Countersign refused the token (expired, spent, tampered...): count it by error code. */
  recordRefusal(action: Decision['action'], code: string): void {
    this.telemetry.recordDecision({ action, outcome: code });
  }

  listCustomers(): Promise<readonly Customer[]> {
    return this.customers.list();
  }

  reset(): Promise<void> {
    this.agent.reset();
    return this.customers.reset();
  }

  async #run(call: ToolCall): Promise<string> {
    validateArguments(call);
    if (call.name === 'refund_payment') {
      const { customerId, amountCents } = TOOL_ARGUMENTS.refund_payment.parse(call.arguments);
      const customer = await this.customers.refund(customerId, amountCents);
      if (!customer) return `customer ${customerId} not found; nothing refunded`;
      return `refunded ${(amountCents / 100).toFixed(2)} EUR to ${customer.name}`;
    }
    const { customerId } = TOOL_ARGUMENTS.delete_customer.parse(call.arguments);
    const deleted = await this.customers.delete(customerId);
    return deleted ? `deleted customer ${customerId}` : `customer ${customerId} was already gone`;
  }
}

/** Arguments are checked when the agent proposes them and again before execution. */
function validateArguments(call: ToolCall): void {
  if (!isToolName(call.name)) throw new UnsupportedToolError(`unknown tool "${call.name}"`);
  const parsed = TOOL_ARGUMENTS[call.name].safeParse(call.arguments);
  if (!parsed.success) throw new UnsupportedToolError(`invalid arguments for "${call.name}"`);
}
