import { describe, expect, it } from 'vitest';
import { collectorReachable, telemetryConfig } from '../src/telemetry-config.ts';

describe('telemetry configuration', () => {
  it('stays off without a collector endpoint', () => {
    expect(telemetryConfig({})).toBeUndefined();
  });

  it('reads the endpoint and service name', () => {
    expect(telemetryConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://lgtm:4318' })).toEqual({
      endpoint: 'http://lgtm:4318',
      serviceName: 'countersign-nest-backend',
      metricIntervalMs: 5_000,
    });
  });

  it('rejects an endpoint that is not a URL', () => {
    expect(() => telemetryConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: 'lgtm' })).toThrow();
  });

  it('treats a collector host that does not resolve as absent', async () => {
    const resolved: string[] = [];
    const up = (host: string) => (resolved.push(host), Promise.resolve());
    const down = () => Promise.reject(new Error('ENOTFOUND'));
    await expect(collectorReachable('http://lgtm:4318', up)).resolves.toBe(true);
    await expect(collectorReachable('http://lgtm:4318', down)).resolves.toBe(false);
    expect(resolved).toEqual(['lgtm']);
  });
});
