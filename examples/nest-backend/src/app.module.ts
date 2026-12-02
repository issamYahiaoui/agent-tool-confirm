import { Module, type DynamicModule } from '@nestjs/common';
import { Countersign, HmacKey, type SpentTokenStore } from 'agent-tool-confirm';
import { CountersignModule } from 'agent-tool-confirm/nestjs';
import { OtelApprovalTelemetry } from './adapters/otel-telemetry.ts';
import { MemoryCustomerRepository } from './adapters/memory-customer-repository.ts';
import { ScriptedAgent } from './adapters/scripted-agent.ts';
import { ApprovalsController } from './api/approvals.controller.ts';
import { ApprovalsService } from './application/approvals.service.ts';
import { AgentPort, ApprovalTelemetry, CustomerRepository } from './application/ports.ts';
import type { Config } from './config.ts';

export interface AppDependencies {
  readonly config: Config;
  readonly store: SpentTokenStore;
  readonly now?: () => number;
  /** Defaults to the OpenTelemetry adapter, a no-op unless `telemetry.ts` started the SDK. */
  readonly telemetry?: ApprovalTelemetry;
}

@Module({})
export class AppModule {
  static register({ config, store, now, telemetry }: AppDependencies): DynamicModule {
    const countersign = new Countersign({
      signer: new HmacKey({ kid: config.COUNTERSIGN_KID, secret: config.COUNTERSIGN_SECRET }),
      store,
      ttlSeconds: config.COUNTERSIGN_TTL_SECONDS,
      ...(now ? { now } : {}),
    });
    return {
      module: AppModule,
      imports: [CountersignModule.forRoot({ countersign })],
      controllers: [ApprovalsController],
      providers: [
        ApprovalsService,
        { provide: AgentPort, useClass: ScriptedAgent },
        { provide: CustomerRepository, useClass: MemoryCustomerRepository },
        { provide: ApprovalTelemetry, useValue: telemetry ?? new OtelApprovalTelemetry() },
      ],
    };
  }
}
