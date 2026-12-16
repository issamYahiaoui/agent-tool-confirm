import { Module, type DynamicModule } from '@nestjs/common';
import { Countersign, HmacKey, type SpentTokenStore } from 'agent-tool-confirm';
import { CountersignModule } from 'agent-tool-confirm/nestjs';
import { OtelApprovalTelemetry } from './adapters/otel-telemetry.ts';
import { MemoryCustomerRepository } from './adapters/memory-customer-repository.ts';
import { OpenAiCompatibleAgent } from './adapters/openai-agent.ts';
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
  /** Only used with `AGENT_MODE=openai`; defaults to the global `fetch`. */
  readonly fetch?: typeof fetch;
}

@Module({})
export class AppModule {
  static register({ config, store, now, telemetry, fetch }: AppDependencies): DynamicModule {
    const countersign = new Countersign({
      signer: new HmacKey({ kid: config.COUNTERSIGN_KID, secret: config.COUNTERSIGN_SECRET }),
      store,
      ttlSeconds: config.COUNTERSIGN_TTL_SECONDS,
      ...(now ? { now } : {}),
    });
    return {
      module: AppModule,
      // `purge: true` drops spent-token rows once their token has expired, every 300 seconds.
      imports: [CountersignModule.forRoot({ countersign, purge: true })],
      controllers: [ApprovalsController],
      providers: [
        ApprovalsService,
        { provide: AgentPort, useValue: createAgent(config, fetch) },
        { provide: CustomerRepository, useClass: MemoryCustomerRepository },
        { provide: ApprovalTelemetry, useValue: telemetry ?? new OtelApprovalTelemetry() },
      ],
    };
  }
}

/** The scripted agent unless a model is configured: no key, no network and no tokens by default. */
function createAgent(config: Config, fetch?: typeof globalThis.fetch): AgentPort {
  const { AGENT_MODE, AGENT_BASE_URL, AGENT_MODEL, AGENT_API_KEY } = config;
  if (AGENT_MODE !== 'openai' || !AGENT_BASE_URL || !AGENT_MODEL) return new ScriptedAgent();
  return new OpenAiCompatibleAgent({
    baseUrl: AGENT_BASE_URL,
    model: AGENT_MODEL,
    maxRequestsPerMinute: config.AGENT_MAX_REQUESTS_PER_MINUTE,
    timeoutMs: config.AGENT_TIMEOUT_MS,
    ...(AGENT_API_KEY ? { apiKey: AGENT_API_KEY } : {}),
    ...(fetch ? { fetch } : {}),
  });
}
