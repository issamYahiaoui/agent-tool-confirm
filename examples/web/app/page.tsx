import Link from 'next/link';
import { ApprovalConsole } from '@/components/approval-console';
import { api, BACKENDS, backendSchema } from '@/lib/api';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function Page({ searchParams }: { searchParams: Promise<{ backend?: string }> }) {
  const parsed = backendSchema.safeParse((await searchParams).backend);
  const backend = parsed.success ? parsed.data : 'nestjs';
  const customers = await api.customers(backend);

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-4 py-10">
      <div className="space-y-3">
        <h1 className="text-4xl leading-tight tracking-tight">Approve a tool call</h1>
        <p className="max-w-2xl text-fg-2">
          The agent proposes a destructive tool call. The backend signs the exact arguments into a single-use
          token. You approve or reject; the backend executes what the token says, once.
        </p>
        <nav className="flex flex-wrap gap-2 pt-2" aria-label="Backend">
          {BACKENDS.map((b) => (
            <Link
              key={b}
              href={`/?backend=${b}`}
              data-testid={`backend-${b}`}
              aria-current={b === backend ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium',
                b === backend ? 'border-fg bg-fg text-on-fg' : 'border-rule-strong hover:bg-surface-2',
              )}
            >
              {b === 'nestjs' ? 'NestJS backend' : 'FastAPI backend'}
            </Link>
          ))}
        </nav>
      </div>
      {customers.ok ? (
        <ApprovalConsole key={backend} backend={backend} initialCustomers={customers.data.customers} />
      ) : (
        <p className="rounded-2xl border border-dashed border-fg p-4 text-sm" role="alert">
          {customers.error.message}. Start it with <code>docker compose up</code>.
        </p>
      )}
    </main>
  );
}
