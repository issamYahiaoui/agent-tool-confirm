import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OpenAiCompatibleAgent, SYSTEM_PROMPT } from '../src/adapters/openai-agent.ts';
import { SlidingWindowRateLimiter } from '../src/adapters/rate-limiter.ts';
import { AgentFailedError, AgentRateLimitedError } from '../src/application/errors.ts';
import { SEED_CUSTOMERS } from '../src/domain/customer.ts';

const TOOLS_FIXTURE = JSON.parse(
  readFileSync(new URL('../../fixtures/tools.json', import.meta.url), 'utf8'),
) as unknown;
const FIXTURE = readFileSync(new URL('../../fixtures/chat-completion-refund.json', import.meta.url), 'utf8');

interface Received {
  readonly url: string;
  readonly headers: IncomingMessage['headers'];
  readonly body: {
    model: string;
    messages: { role: string; content: string }[];
    tools: { type: string; function: { name: string; parameters: Record<string, unknown> } }[];
    tool_choice: string;
    parallel_tool_calls: boolean;
  };
}

/** A local stand-in for the provider: answers with the next queued status and body. */
class StubProvider {
  readonly received: Received[] = [];
  readonly replies: { status: number; body: string }[] = [];
  #server: Server | undefined;

  async start(): Promise<string> {
    this.#server = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
      req.on('end', () => {
        this.received.push({
          url: req.url ?? '',
          headers: req.headers,
          body: JSON.parse(raw) as Received['body'],
        });
        const reply = this.replies.shift() ?? { status: 200, body: FIXTURE };
        res.writeHead(reply.status, { 'content-type': 'application/json' }).end(reply.body);
      });
    });
    await new Promise<void>((resolve) => this.#server?.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}/v1/`;
  }

  stop(): Promise<void> {
    return new Promise((resolve) => this.#server?.close(() => resolve()));
  }
}

function completionWith(name: string, args: string): string {
  const fixture = JSON.parse(FIXTURE) as { choices: { message: { tool_calls: { function: object }[] } }[] };
  const [choice] = fixture.choices;
  if (choice?.message.tool_calls[0]) choice.message.tool_calls[0].function = { name, arguments: args };
  return JSON.stringify(fixture);
}

describe('OpenAI-compatible agent', () => {
  const provider = new StubProvider();
  let baseUrl: string;
  let spans: InMemorySpanExporter;
  let tracerProvider: TracerProvider;

  beforeAll(async () => {
    baseUrl = await provider.start();
  });
  afterAll(() => provider.stop());
  beforeEach(() => {
    provider.received.length = 0;
    provider.replies.length = 0;
    spans = new InMemorySpanExporter();
    tracerProvider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter: spans })] });
  });

  function agent(overrides: { apiKey?: string; limiter?: SlidingWindowRateLimiter } = {}) {
    return new OpenAiCompatibleAgent({
      baseUrl,
      model: 'gpt-4.1-mini',
      maxRequestsPerMinute: 10,
      timeoutMs: 2_000,
      tracer: tracerProvider.getTracer('test'),
      ...overrides,
    });
  }

  it('turns the recorded response into the call it proposes, after one well-formed request', async () => {
    const call = await agent({ apiKey: 'sk-test' }).proposeNext(SEED_CUSTOMERS);
    expect(call).toEqual({
      name: 'refund_payment',
      arguments: { customerId: 'cus_1002', amountCents: 1500 },
    });

    const [request] = provider.received;
    expect(request?.url).toBe('/v1/chat/completions');
    expect(request?.headers.authorization).toBe('Bearer sk-test');
    expect(request?.body).toMatchObject({
      model: 'gpt-4.1-mini',
      tool_choice: 'required',
      parallel_tool_calls: false,
    });
    expect(request?.body.messages[0]).toEqual({ role: 'system', content: SYSTEM_PROMPT });
    expect(request?.body.messages[1]?.content).toContain('cus_1004');
    expect(request?.body.tools.map((tool) => tool.function.name)).toEqual([
      'delete_customer',
      'refund_payment',
    ]);
    expect(request?.body.tools[1]?.function.parameters).toMatchObject({
      type: 'object',
      required: ['customerId', 'amountCents'],
      additionalProperties: false,
    });
    expect(request?.body.tools[1]?.function.parameters).not.toHaveProperty('$schema');
    expect(request?.body.tools, 'same tool definitions as the Python backend').toEqual(TOOLS_FIXTURE);
  });

  it('sends no authorization header without a key', async () => {
    await agent().proposeNext(SEED_CUSTOMERS);
    expect(provider.received[0]?.headers.authorization).toBeUndefined();
  });

  it('records a chat span with usage and no prompt or completion', async () => {
    await agent().proposeNext(SEED_CUSTOMERS);
    await tracerProvider.forceFlush();
    const [span] = spans.getFinishedSpans();
    expect(span?.name).toBe('chat gpt-4.1-mini');
    expect(span?.attributes).toEqual({
      'gen_ai.operation.name': 'chat',
      'gen_ai.provider.name': 'openai',
      'gen_ai.request.model': 'gpt-4.1-mini',
      'server.address': '127.0.0.1',
      'gen_ai.response.model': 'gpt-4.1-mini-2025-04-14',
      'gen_ai.response.finish_reasons': ['tool_calls'],
      'gen_ai.usage.input_tokens': 312,
      'gen_ai.usage.output_tokens': 24,
    });
  });

  it.each([
    ['an unknown tool', completionWith('drop_database', '{}'), /unknown tool "drop_database"/],
    ['arguments that are not JSON', completionWith('delete_customer', '{customerId:'), /not JSON/],
    [
      'arguments outside the schema',
      completionWith('refund_payment', '{"customerId":"cus_1001","amountCents":-5}'),
      /invalid arguments/,
    ],
    [
      'an extra argument',
      completionWith('delete_customer', '{"customerId":"cus_1001","force":true}'),
      /invalid arguments/,
    ],
    [
      'no tool call',
      JSON.stringify({ choices: [{ message: { content: 'Sure!' } }] }),
      /unexpected model response/,
    ],
    ['a body that is not JSON', '<html>', /unexpected model response/],
  ])('refuses %s', async (_case, body, message) => {
    provider.replies.push({ status: 200, body });
    await expect(agent().proposeNext(SEED_CUSTOMERS)).rejects.toThrow(message);
  });

  it('reports a provider error by status only and marks the span', async () => {
    provider.replies.push({ status: 401, body: '{"error":{"message":"bad key sk-test"}}' });
    const failure = agent({ apiKey: 'sk-test' }).proposeNext(SEED_CUSTOMERS);
    await expect(failure).rejects.toThrow(AgentFailedError);
    await expect(failure).rejects.toThrow('the model provider answered HTTP 401');
    await tracerProvider.forceFlush();
    expect(spans.getFinishedSpans()[0]?.attributes['error.type']).toBe('AgentFailedError');
  });

  it('fails cleanly when the provider is unreachable', async () => {
    const offline = new OpenAiCompatibleAgent({
      baseUrl: 'http://127.0.0.1:9/v1',
      model: 'm',
      maxRequestsPerMinute: 10,
      timeoutMs: 2_000,
    });
    await expect(offline.proposeNext(SEED_CUSTOMERS)).rejects.toThrow('the model provider is unreachable');
  });

  it('stops calling the provider once the window is full, without sending a request', async () => {
    let now = 0;
    const limited = agent({ limiter: new SlidingWindowRateLimiter(2, { now: () => now }) });
    await limited.proposeNext(SEED_CUSTOMERS);
    await limited.proposeNext(SEED_CUSTOMERS);
    await expect(limited.proposeNext(SEED_CUSTOMERS)).rejects.toThrow(AgentRateLimitedError);
    expect(provider.received).toHaveLength(2);
    now = 60_000;
    await expect(limited.proposeNext(SEED_CUSTOMERS)).resolves.toBeDefined();
  });

  it('proposes nothing, and calls nobody, when no customer is left', async () => {
    await expect(agent().proposeNext([])).resolves.toBeUndefined();
    expect(provider.received).toHaveLength(0);
  });
});
