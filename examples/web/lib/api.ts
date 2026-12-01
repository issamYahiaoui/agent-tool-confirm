import 'server-only';
import { z } from 'zod';

/**
 * The one typed client for both example backends. Every response is validated with Zod,
 * and errors come back as values, never thrown, so the UI can show them.
 */
export const BACKENDS = ['nestjs', 'fastapi'] as const;
export const backendSchema = z.enum(BACKENDS);
export type Backend = z.infer<typeof backendSchema>;

const envSchema = z.object({
  NEST_BACKEND_URL: z.url().default('http://localhost:3001'),
  FASTAPI_BACKEND_URL: z.url().default('http://localhost:3002'),
});

const toolCallSchema = z.object({ name: z.string(), arguments: z.record(z.string(), z.json()) });
const customerSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  refundedCents: z.number(),
});
const previewSchema = z.object({
  backend: backendSchema,
  token: z.string(),
  call: toolCallSchema,
  jti: z.string(),
  issuedAt: z.number(),
  expiresAt: z.number(),
});
const confirmSchema = z.object({ backend: backendSchema, executed: toolCallSchema, outcome: z.string() });
const rejectSchema = z.object({ backend: backendSchema, rejected: toolCallSchema });
const customersSchema = z.object({ backend: backendSchema, customers: z.array(customerSchema) });
const errorSchema = z.object({ error: z.string(), message: z.string() });

export type ToolCall = z.infer<typeof toolCallSchema>;
export type Customer = z.infer<typeof customerSchema>;
export type Preview = z.infer<typeof previewSchema>;
export type Confirmation = z.infer<typeof confirmSchema>;
export type Rejection = z.infer<typeof rejectSchema>;
export type ApiError = z.infer<typeof errorSchema> & { status: number };
export type Result<T> = { ok: true; data: T } | { ok: false; error: ApiError };

function baseUrl(backend: Backend): string {
  const env = envSchema.parse(process.env);
  return backend === 'nestjs' ? env.NEST_BACKEND_URL : env.FASTAPI_BACKEND_URL;
}

async function call<T>(
  backend: Backend,
  path: string,
  schema: z.ZodType<T>,
  init: { method?: 'GET' | 'POST'; token?: string } = {},
): Promise<Result<T>> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl(backend)}${path}`, {
      method: init.method ?? 'GET',
      headers: init.token ? { 'x-countersign-token': init.token } : {},
      cache: 'no-store',
    });
  } catch {
    return {
      ok: false,
      error: { status: 503, error: 'unreachable', message: `${backend} backend is not running` },
    };
  }
  const body: unknown = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) {
    const parsed = errorSchema.safeParse(body);
    const fallback = { error: 'http_error', message: `HTTP ${response.status}` };
    return { ok: false, error: { status: response.status, ...(parsed.success ? parsed.data : fallback) } };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      error: { status: 502, error: 'bad_response', message: z.prettifyError(parsed.error) },
    };
  }
  return { ok: true, data: parsed.data };
}

export const api = {
  customers: (backend: Backend) => call(backend, '/customers', customersSchema),
  propose: (backend: Backend) => call(backend, '/proposals', previewSchema, { method: 'POST' }),
  confirm: (backend: Backend, token: string) =>
    call(backend, '/approvals/confirm', confirmSchema, { method: 'POST', token }),
  reject: (backend: Backend, token: string) =>
    call(backend, '/approvals/reject', rejectSchema, { method: 'POST', token }),
  reset: (backend: Backend) => call(backend, '/reset', z.object({}), { method: 'POST' }),
};
