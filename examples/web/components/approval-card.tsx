'use client';

import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import type { Preview } from '@/lib/api';

export type Decision = 'pending' | 'approved' | 'rejected';

const BADGE = {
  pending: { variant: 'danger', label: 'needs approval' },
  approved: { variant: 'success', label: 'approved and executed' },
  rejected: { variant: 'default', label: 'rejected' },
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
        <div className="flex items-center justify-between gap-2">
          <CardTitle>The agent wants to run a destructive tool</CardTitle>
          <Badge variant={BADGE[decision].variant} data-testid="decision">
            {BADGE[decision].label}
          </Badge>
        </div>
        <CardDescription>
          These arguments are signed into the token. Approving executes exactly this call, once.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="font-mono text-sm">
          <span className="text-accent font-semibold" data-testid="tool-name">
            {preview.call.name}
          </span>
          <span className="text-zinc-400">(…)</span>
        </div>
        <table className="w-full text-sm" data-testid="tool-arguments">
          <tbody>
            {Object.entries(preview.call.arguments).map(([key, value]) => (
              <tr key={key} className="border-t border-zinc-100">
                <td className="py-1.5 pr-4 font-mono text-zinc-500">{key}</td>
                <td className="py-1.5 font-mono">{formatValue(value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="truncate font-mono text-xs text-zinc-400" title={preview.token}>
          token {preview.token.slice(0, 48)}…
        </p>
      </CardContent>
      <CardFooter className="justify-between">
        <span className="text-xs text-zinc-500" data-testid="expiry">
          {decision === 'pending'
            ? expired
              ? 'expired'
              : `expires in ${secondsLeft}s`
            : `token ${decision}`}
        </span>
        <div className="flex gap-2">
          <Button variant="reject" disabled={busy || decision !== 'pending'} onClick={props.onReject}>
            Reject
          </Button>
          <Button variant="approve" disabled={busy || decision !== 'pending'} onClick={props.onApprove}>
            Approve
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}
