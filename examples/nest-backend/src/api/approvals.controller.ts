import { Controller, Get, HttpCode, Inject, Post, UseFilters } from '@nestjs/common';
import type { VerifiedCall } from 'agent-tool-confirm';
import { Countersigned, CountersignedCall } from 'agent-tool-confirm/nestjs';
import { ApprovalsService } from '../application/approvals.service.ts';
import { ApplicationErrorFilter } from './error.filter.ts';
import { RefusalFilter } from './refusal.filter.ts';

const BACKEND = 'nestjs';

@Controller()
@UseFilters(ApplicationErrorFilter)
export class ApprovalsController {
  constructor(@Inject(ApprovalsService) private readonly approvals: ApprovalsService) {}

  @Get('health')
  health() {
    return { ok: true, backend: BACKEND };
  }

  @Get('customers')
  async customers() {
    return { backend: BACKEND, customers: await this.approvals.listCustomers() };
  }

  /** The agent proposes a destructive call; the response carries the token for the approval card. */
  @Post('proposals')
  @HttpCode(200)
  async propose() {
    return { backend: BACKEND, ...(await this.approvals.propose()) };
  }

  /** Approve: the guard confirms the token from the header; arguments come only from the token. */
  @Post('approvals/confirm')
  @HttpCode(200)
  @Countersigned()
  @UseFilters(RefusalFilter)
  async confirm(@CountersignedCall() verified: VerifiedCall) {
    return { backend: BACKEND, ...(await this.approvals.execute(verified)) };
  }

  /** Reject: spends the token so it can never be confirmed later. */
  @Post('approvals/reject')
  @HttpCode(200)
  @Countersigned({ action: 'reject' })
  @UseFilters(RefusalFilter)
  reject(@CountersignedCall() verified: VerifiedCall) {
    return { backend: BACKEND, rejected: this.approvals.reject(verified) };
  }

  @Post('reset')
  @HttpCode(204)
  async reset() {
    await this.approvals.reset();
  }
}
