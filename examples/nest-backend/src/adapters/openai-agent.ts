import { SpanKind, SpanStatusCode, trace, type Span, type Tracer } from '@opentelemetry/api';
import type { ToolCall } from 'agent-tool-confirm';
import { z } from 'zod';
import { AgentFailedError, AgentRateLimitedError } from '../application/errors.ts';
import { AgentPort } from '../application/ports.ts';
import type { Customer } from '../domain/customer.ts';
import { TOOL_ARGUMENTS, TOOL_DESCRIPTIONS, isToolName, type ToolName } from '../domain/tools.ts';
import { SlidingWindowRateLimiter } from './rate-limiter.ts';

export interface OpenAiAgentOptions {
  /** Up to and including the version segment, for example `https://api.openai.com/v1`. */
  readonly baseUrl: string;
  /** Sent as a bearer token when set; local gateways often need none. */
  readonly apiKey?: string;
  readonly model: string;
  readonly maxRequestsPerMinute: number;
  readonly timeoutMs: number;
  readonly fetch?: typeof fetch;
  readonly tracer?: Tracer;
  readonly limiter?: SlidingWindowRateLimiter;
}

export const SYSTEM_PROMPT = [
  'You are the admin agent of a small online shop.',
  'Propose exactly one action on one of the customers listed by calling one tool.',
  'A human reviews every call before it runs, and may reject it.',
].join(' ');

/** The part of a chat completion this adapter reads. Anything else in the response is ignored. */
const chatCompletionSchema = z.object({
  model: z.string().optional(),
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        message: z.object({
          tool_calls: z
            .array(
              z.object({
                type: z.literal('function'),
                function: z.object({ name: z.string(), arguments: z.string() }),
              }),
            )
            .min(1, 'the model called no tool'),
        }),
      }),
    )
    .min(1, 'the response has no choices'),
  usage: z.object({ prompt_tokens: z.number().int(), completion_tokens: z.number().int() }).optional(),
});

type ChatCompletion = z.infer<typeof chatCompletionSchema>;

const TOOLS = (Object.keys(TOOL_ARGUMENTS) as ToolName[]).map((name) => {
  const parameters: Record<string, unknown> = z.toJSONSchema(TOOL_ARGUMENTS[name], { io: 'input' });
  delete parameters.$schema; // the dialect line; some providers reject unknown top-level keywords
  return { type: 'function', function: { name, description: TOOL_DESCRIPTIONS[name], parameters } };
});

/**
 * Asks a model behind any OpenAI-compatible Chat Completions endpoint to propose one tool call.
 * The answer is validated with Zod before it reaches Countersign: one known tool, arguments that
 * parse as JSON and match that tool's schema. Each request is a `chat {model}` span (GenAI semantic
 * conventions v0.1.0); prompts and completions are never recorded.
 */
export class OpenAiCompatibleAgent extends AgentPort {
  readonly #options: OpenAiAgentOptions;
  readonly #url: URL;
  readonly #fetch: typeof fetch;
  readonly #tracer: Tracer;
  readonly #limiter: SlidingWindowRateLimiter;

  constructor(options: OpenAiAgentOptions) {
    super();
    this.#options = options;
    this.#url = new URL(`${options.baseUrl.replace(/\/+$/, '')}/chat/completions`);
    this.#fetch = options.fetch ?? fetch;
    this.#tracer = options.tracer ?? trace.getTracer('countersign-example');
    this.#limiter = options.limiter ?? new SlidingWindowRateLimiter(options.maxRequestsPerMinute);
  }

  reset(): void {
    // Stateless: every proposal is one request with the current customers.
  }

  async proposeNext(customers: readonly Customer[]): Promise<ToolCall | undefined> {
    if (customers.length === 0) return undefined;
    if (!this.#limiter.tryAcquire()) {
      throw new AgentRateLimitedError(
        `at most ${this.#options.maxRequestsPerMinute} model requests per minute; try again shortly`,
      );
    }
    const { model } = this.#options;
    return this.#tracer.startActiveSpan(
      `chat ${model}`,
      {
        kind: SpanKind.CLIENT,
        attributes: {
          'gen_ai.operation.name': 'chat',
          'gen_ai.provider.name': 'openai',
          'gen_ai.request.model': model,
          'server.address': this.#url.hostname,
        },
      },
      async (span) => {
        try {
          const completion = await this.#complete(customers);
          recordResponse(span, completion);
          return toToolCall(completion);
        } catch (error) {
          const errorType = error instanceof Error ? error.constructor.name : 'unknown';
          span.setAttribute('error.type', errorType);
          span.setStatus({ code: SpanStatusCode.ERROR, message: errorType });
          throw error;
        } finally {
          span.end();
        }
      },
    );
  }

  async #complete(customers: readonly Customer[]): Promise<ChatCompletion> {
    const { apiKey, model, timeoutMs } = this.#options;
    const body = {
      model,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `Customers:\n${JSON.stringify(customers)}` },
      ],
      tools: TOOLS,
      tool_choice: 'required',
      parallel_tool_calls: false,
    };
    let response: Response;
    try {
      response = await this.#fetch(this.#url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error && error.name === 'TimeoutError' ? 'timed out' : 'is unreachable';
      throw new AgentFailedError(`the model provider ${reason}`);
    }
    if (!response.ok) throw new AgentFailedError(`the model provider answered HTTP ${response.status}`);
    const parsed = chatCompletionSchema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) {
      throw new AgentFailedError(`unexpected model response: ${parsed.error.issues[0]?.message ?? ''}`);
    }
    return parsed.data;
  }
}

function recordResponse(span: Span, { model, choices, usage }: ChatCompletion): void {
  if (model) span.setAttribute('gen_ai.response.model', model);
  const reasons = choices.flatMap((choice) => (choice.finish_reason ? [choice.finish_reason] : []));
  if (reasons.length > 0) span.setAttribute('gen_ai.response.finish_reasons', reasons);
  if (usage) {
    span.setAttribute('gen_ai.usage.input_tokens', usage.prompt_tokens);
    span.setAttribute('gen_ai.usage.output_tokens', usage.completion_tokens);
  }
}

/** First tool call of the first choice, checked against the tool's own schema. */
function toToolCall(completion: ChatCompletion): ToolCall {
  const [toolCall] = completion.choices[0]?.message.tool_calls ?? [];
  if (!toolCall) throw new AgentFailedError('the model called no tool');
  const { name, arguments: raw } = toolCall.function;
  if (!isToolName(name)) throw new AgentFailedError(`the model called an unknown tool "${name}"`);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new AgentFailedError(`the model sent arguments for "${name}" that are not JSON`);
  }
  const parsed = TOOL_ARGUMENTS[name].safeParse(json);
  if (!parsed.success) throw new AgentFailedError(`the model sent invalid arguments for "${name}"`);
  return { name, arguments: parsed.data };
}
