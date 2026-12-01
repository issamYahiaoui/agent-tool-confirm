'use client';

import { useEffect, useState, useTransition } from 'react';
import { confirmAction, customersAction, proposeAction, rejectAction, resetAction } from '@/app/actions';
import { ApprovalCard, type Decision } from '@/components/approval-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ApiError, Backend, Customer, Preview } from '@/lib/api';

interface LogEntry {
  readonly id: number;
  readonly ok: boolean;
  readonly text: string;
}

export function ApprovalConsole({
  backend,
  initialCustomers,
}: {
  backend: Backend;
  initialCustomers: Customer[];
}) {
  const [customers, setCustomers] = useState(initialCustomers);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [decision, setDecision] = useState<Decision>('pending');
  const [log, setLog] = useState<LogEntry[]>([]);
  const [busy, startTransition] = useTransition();
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  const record = (ok: boolean, text: string) =>
    setLog((entries) => [{ id: Date.now() + entries.length, ok, text }, ...entries].slice(0, 6));
  const fail = (error: ApiError) => record(false, `${error.status} ${error.error}: ${error.message}`);
  const refresh = async () => {
    const result = await customersAction(backend);
    if (result.ok) setCustomers(result.data.customers);
  };

  const ask = () =>
    startTransition(async () => {
      const result = await proposeAction(backend);
      if (!result.ok) {
        fail(result.error);
        return;
      }
      setPreview(result.data);
      setDecision('pending');
      record(true, `${backend} signed ${result.data.call.name} into a token`);
    });

  const decide = (approve: boolean) =>
    startTransition(async () => {
      if (!preview) return;
      if (approve) {
        const result = await confirmAction(backend, preview.token);
        if (!result.ok) {
          fail(result.error);
          return;
        }
        setDecision('approved');
        record(true, `executed: ${result.data.outcome}`);
      } else {
        const result = await rejectAction(backend, preview.token);
        if (!result.ok) {
          fail(result.error);
          return;
        }
        setDecision('rejected');
        record(true, `rejected ${result.data.rejected.name}; the token is spent`);
      }
      await refresh();
    });

  const replay = () =>
    startTransition(async () => {
      if (!preview) return;
      const result = await confirmAction(backend, preview.token);
      if (result.ok) record(true, `executed again: ${result.data.outcome}`);
      else fail(result.error);
    });

  const reset = () =>
    startTransition(async () => {
      await resetAction(backend);
      setPreview(null);
      setLog([]);
      await refresh();
    });

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_20rem]" data-ready={hydrated}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button onClick={ask} disabled={busy} data-testid="ask-agent">
            Ask the agent for its next action
          </Button>
          {preview && decision !== 'pending' && (
            <Button variant="ghost" onClick={replay} disabled={busy} data-testid="replay">
              Send the same token again
            </Button>
          )}
          <Button variant="ghost" onClick={reset} disabled={busy}>
            Reset demo
          </Button>
        </div>
        {preview ? (
          <ApprovalCard
            preview={preview}
            decision={decision}
            busy={busy}
            onApprove={() => decide(true)}
            onReject={() => decide(false)}
          />
        ) : (
          <Card className="border-dashed p-8 text-center text-sm text-zinc-500">
            No pending tool call. Ask the agent for one.
          </Card>
        )}
        <ol className="space-y-1.5 font-mono text-xs" data-testid="log">
          {log.map((entry) => (
            <li key={entry.id} className={entry.ok ? 'text-emerald-700' : 'text-red-700'}>
              {entry.ok ? '✓' : '✗'} {entry.text}
            </li>
          ))}
        </ol>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Customers</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm" data-testid="customers">
            {customers.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2">
                <span>
                  {c.name} <span className="font-mono text-xs text-zinc-400">{c.id}</span>
                </span>
                {c.refundedCents > 0 && (
                  <Badge variant="success">−{(c.refundedCents / 100).toFixed(2)} €</Badge>
                )}
              </li>
            ))}
            {customers.length === 0 && <li className="text-zinc-500">No customers left.</li>}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
