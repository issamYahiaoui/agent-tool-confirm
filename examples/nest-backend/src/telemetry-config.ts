import { lookup } from 'node:dns/promises';
import { z } from 'zod';

const telemetryEnv = z.object({
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
  OTEL_SERVICE_NAME: z.string().min(1).default('countersign-nest-backend'),
  OTEL_METRIC_EXPORT_INTERVAL: z.coerce.number().int().min(100).default(5_000),
});

export interface TelemetryConfig {
  readonly endpoint: string;
  readonly serviceName: string;
  readonly metricIntervalMs: number;
}

/** `undefined` when no collector endpoint is set: telemetry stays off. */
export function telemetryConfig(env: NodeJS.ProcessEnv): TelemetryConfig | undefined {
  const parsed = telemetryEnv.parse(env);
  if (!parsed.OTEL_EXPORTER_OTLP_ENDPOINT) return undefined;
  return {
    endpoint: parsed.OTEL_EXPORTER_OTLP_ENDPOINT,
    serviceName: parsed.OTEL_SERVICE_NAME,
    metricIntervalMs: parsed.OTEL_METRIC_EXPORT_INTERVAL,
  };
}

/** True when the collector's host resolves, which in compose means the `obs` profile is up. */
export async function collectorReachable(
  endpoint: string,
  resolve: (host: string) => Promise<unknown> = lookup,
): Promise<boolean> {
  try {
    await resolve(new URL(endpoint).hostname);
    return true;
  } catch {
    return false;
  }
}
