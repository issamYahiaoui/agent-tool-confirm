import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import {
  AggregationTemporality,
  DataPointType,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
  type MetricData,
} from '@opentelemetry/sdk-metrics';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { beforeEach, describe, expect, it } from 'vitest';
import { EXECUTE_TOOL_BUCKETS, OtelApprovalTelemetry } from '../src/adapters/otel-telemetry.ts';

describe('OpenTelemetry adapter', () => {
  let spans: InMemorySpanExporter;
  let metricExporter: InMemoryMetricExporter;
  let tracerProvider: TracerProvider;
  let meterProvider: MeterProvider;
  let logs: Record<string, unknown>[];
  let telemetry: OtelApprovalTelemetry;

  beforeEach(() => {
    spans = new InMemorySpanExporter();
    tracerProvider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter: spans })] });
    metricExporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({
      exporter: metricExporter,
      exportIntervalMillis: 60_000,
    });
    meterProvider = new MeterProvider({ readers: [reader] });
    logs = [];
    telemetry = new OtelApprovalTelemetry(
      tracerProvider.getTracer('test'),
      meterProvider.getMeter('test'),
      (line) => logs.push(line),
    );
  });

  async function finishedSpans() {
    await tracerProvider.forceFlush();
    return spans.getFinishedSpans();
  }

  async function metric(name: string): Promise<MetricData | undefined> {
    await meterProvider.forceFlush();
    const all = metricExporter.getMetrics().flatMap((r) => r.scopeMetrics.flatMap((s) => s.metrics));
    return all.findLast((m) => m.descriptor.name === name);
  }

  it('wraps a tool execution in an execute_tool span without its arguments', async () => {
    await expect(telemetry.executeTool('refund_payment', () => Promise.resolve('ok'))).resolves.toBe('ok');
    const [span] = await finishedSpans();
    expect(span?.name).toBe('execute_tool refund_payment');
    expect(span?.kind).toBe(SpanKind.INTERNAL);
    expect(span?.attributes).toEqual({
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'refund_payment',
      'gen_ai.tool.type': 'function',
    });
    const duration = await metric('gen_ai.execute_tool.duration');
    expect(duration?.descriptor.unit).toBe('s');
    expect(duration?.dataPointType).toBe(DataPointType.HISTOGRAM);
    const point = duration?.dataPoints[0]?.value as { buckets: { boundaries: number[] }; count: number };
    expect(point.buckets.boundaries).toEqual(EXECUTE_TOOL_BUCKETS);
    expect(point.count).toBe(1);
  });

  it('marks a failed execution with error.type and rethrows', async () => {
    class LedgerDown extends Error {}
    await expect(
      telemetry.executeTool('delete_customer', () => Promise.reject(new LedgerDown())),
    ).rejects.toThrow(LedgerDown);
    const [span] = await finishedSpans();
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(span?.attributes['error.type']).toBe('LedgerDown');
    const duration = await metric('gen_ai.execute_tool.duration');
    expect(duration?.dataPoints[0]?.attributes['error.type']).toBe('LedgerDown');
  });

  it('counts decisions by action and outcome and logs them as JSON', async () => {
    telemetry.recordDecision({ action: 'confirm', outcome: 'accepted', tool: 'refund_payment' });
    telemetry.recordDecision({ action: 'confirm', outcome: 'spent' });
    telemetry.recordDecision({ action: 'confirm', outcome: 'spent' });
    const decisions = await metric('countersign.decisions');
    const counts = decisions?.dataPoints.map((p) => [p.attributes['countersign.outcome'], p.value]);
    expect(counts).toEqual([
      ['accepted', 1],
      ['spent', 2],
    ]);
    expect(logs[1]).toMatchObject({ msg: 'countersign decision', action: 'confirm', outcome: 'spent' });
  });
});
