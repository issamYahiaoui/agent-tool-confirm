'use server';

import { z } from 'zod';
import { api, backendSchema, type Result } from '@/lib/api';

// Server Functions are reachable by direct POST, so every input is validated here.
const tokenSchema = z.string().min(1).max(65_536);

function invalid<T>(message: string): Result<T> {
  return { ok: false, error: { status: 400, error: 'invalid_input', message } };
}

export async function proposeAction(backend: unknown) {
  const parsed = backendSchema.safeParse(backend);
  return parsed.success ? api.propose(parsed.data) : invalid<never>('unknown backend');
}

export async function confirmAction(backend: unknown, token: unknown) {
  const b = backendSchema.safeParse(backend);
  const t = tokenSchema.safeParse(token);
  return b.success && t.success ? api.confirm(b.data, t.data) : invalid<never>('bad backend or token');
}

export async function rejectAction(backend: unknown, token: unknown) {
  const b = backendSchema.safeParse(backend);
  const t = tokenSchema.safeParse(token);
  return b.success && t.success ? api.reject(b.data, t.data) : invalid<never>('bad backend or token');
}

export async function customersAction(backend: unknown) {
  const parsed = backendSchema.safeParse(backend);
  return parsed.success ? api.customers(parsed.data) : invalid<never>('unknown backend');
}

export async function resetAction(backend: unknown) {
  const parsed = backendSchema.safeParse(backend);
  return parsed.success ? api.reset(parsed.data) : invalid<never>('unknown backend');
}
