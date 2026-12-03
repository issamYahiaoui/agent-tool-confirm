'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { State } from '@/components/ui/state';
import type { Preview } from '@/lib/api';

export type Decision = 'pending' | 'approved' | 'rejected';

const STATE = {
  pending: { kind: 'warn', label: 'needs approval' },
  approved: { kind: 'ok', label: 'approved and executed' },
  rejected: { kind: 'none', label: 'rejected' },
} as const;

function useSecondsLeft(expiresAt: number): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(timer);
  }, []);
  return Math.max(0, Math.floor(expiresAt - now));
}

function formatValue(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** The approve or reject card: shows exactly what the token covers, nothing the model can change. */
export function ApprovalCard(props: {
  preview: Preview;
  decision: Decision;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  const { preview, decision, busy } = props;
  const secondsLeft = useSecondsLeft(preview.expiresAt);
  const expired = secondsLeft === 0;
  return (
    <Card data-testid="approval-card" className="overflow-hidden">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>The agent wants to run a destructive tool</CardTitle>
          <State kind={STATE[decision].kind} data-testid="decision">
            {STATE[decision].label}
          </State>
        </div>
        <CardDescription>
          These arguments are signed into the token. Approving executes exactly this call, once.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="font-mono text-sm">
          <span className="font-medium text-fg" data-testid="tool-name">
            {preview.call.name}
          </span>
          <span className="text-fg-3">(…)</span>
        </div>
        <figure className="block">
          <figcaption>Arguments</figcaption>
          <div className="scroll">
            <table className="data" data-testid="tool-arguments">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Value</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(preview.call.arguments).map(([key, value]) => (
                  <tr key={key}>
                    <td className="font-mono text-[13px] text-fg-3">{key}</td>
                    <td className="font-mono text-[13px] break-all">{formatValue(value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </figure>
        <p className="truncate font-mono text-xs text-fg-3" title={preview.token}>
          token {preview.token.slice(0, 48)}…
        </p>
      </CardContent>
      <CardFooter className="flex-wrap justify-between">
        <span className="text-sm text-fg-3" data-testid="expiry">
          {decision === 'pending'
            ? expired
              ? 'expired'
              : `expires in ${secondsLeft}s`
            : `token ${decision}`}
        </span>
        <div className="flex gap-2">
          <Button variant="outline" disabled={busy || decision !== 'pending'} onClick={props.onReject}>
            Reject
          </Button>
          <Button disabled={busy || decision !== 'pending'} onClick={props.onApprove}>
            Approve
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}
