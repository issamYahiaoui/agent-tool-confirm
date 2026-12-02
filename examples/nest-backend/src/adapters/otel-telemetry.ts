import { SpanKind, SpanStatusCode, metrics, trace, type Meter, type Tracer } from '@opentelemetry/api';
import { ApprovalTelemetry, type Decision } from '../application/ports.ts';

/** Bucket boundaries GenAI semantic conventions v0.1.0 give for `gen_ai.execute_tool.duration`. */
export const EXECUTE_TOOL_BUCKETS = [
  0.01, 0.02, 0.04, 0.08, 0.16, 0.32, 0.64, 1.28, 2.56, 5.12, 10.24, 20.48, 40.96, 81.92,
];

const SCOPE = 'countersign-example';

export type LogLine = (fields: Record<string, unknown>) => void;

const stdoutJson: LogLine = (fields) => console.log(JSON.stringify(fields));

/**
 * OpenTelemetry adapter, GenAI semantic conventions v0.1.0 (ADR 0006): an `execute_tool {tool}`
 * span and the `gen_ai.execute_tool.duration` histogram per execution, plus a
 * `countersign.decisions` counter by action and outcome. Tool arguments and results are never
 * recorded. Without a registered SDK the global tracer and meter are no-ops.
 */
export class OtelApprovalTelemetry extends ApprovalTelemetry {
  readonly #tracer: Tracer;
  readonly #duration;
  readonly #decisions;
  readonly #log: LogLine;

  constructor(
    tracer: Tracer = trace.getTracer(SCOPE),
    meter: Meter = metrics.getMeter(SCOPE),
    log: LogLine = stdoutJson,
  ) {
    super();
    this.#tracer = tracer;
    this.#log = log;
    this.#duration = meter.createHistogram('gen_ai.execute_tool.duration', {
      description: 'The duration of a single tool execution.',
      unit: 's',
      advice: { explicitBucketBoundaries: EXECUTE_TOOL_BUCKETS },
    });
    this.#decisions = meter.createCounter('countersign.decisions', {
      description: 'Approval decisions by action and outcome (accepted or a Countersign error code).',
      unit: '{decision}',
    });
  }

  executeTool<T>(tool: string, run: () => Promise<T>): Promise<T> {
    const attributes = { 'gen_ai.operation.name': 'execute_tool', 'gen_ai.tool.name': tool };
    return this.#tracer.startActiveSpan(
      `execute_tool ${tool}`,
      { kind: SpanKind.INTERNAL, attributes: { ...attributes, 'gen_ai.tool.type': 'function' } },
      async (span) => {
        const started = performance.now();
        let errorType: string | undefined;
        try {
          return await run();
        } catch (error) {
          errorType = error instanceof Error ? error.constructor.name : 'unknown';
          span.setAttribute('error.type', errorType);
          span.setStatus({ code: SpanStatusCode.ERROR, message: errorType });
          throw error;
        } finally {
          const seconds = (performance.now() - started) / 1000;
          this.#duration.record(seconds, errorType ? { ...attributes, 'error.type': errorType } : attributes);
          span.end();
        }
      },
    );
  }

  recordDecision({ action, outcome, tool }: Decision): void {
    const attributes = {
      'countersign.action': action,
      'countersign.outcome': outcome,
      ...(tool ? { 'gen_ai.tool.name': tool } : {}),
    };
    this.#decisions.add(1, attributes);
    const traceId = trace.getActiveSpan()?.spanContext().traceId;
    this.#log({ level: 'info', msg: 'countersign decision', action, outcome, tool, trace_id: traceId });
  }
}
