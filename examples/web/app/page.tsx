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
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">✍️ Countersign</h1>
        <p className="text-sm text-zinc-600">
          The agent proposes a destructive tool call. The backend signs the exact arguments into a single-use
          token. You approve or reject; the backend executes what the token says, once.
        </p>
        <nav className="flex gap-1 pt-2 text-sm" aria-label="Backend">
          {BACKENDS.map((b) => (
            <Link
              key={b}
              href={`/?backend=${b}`}
              data-testid={`backend-${b}`}
              className={cn(
                'rounded-md px-3 py-1.5',
                b === backend ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100',
              )}
            >
              {b === 'nestjs' ? 'NestJS backend' : 'FastAPI backend'}
            </Link>
          ))}
        </nav>
      </header>
      {customers.ok ? (
        <ApprovalConsole key={backend} backend={backend} initialCustomers={customers.data.customers} />
      ) : (
        <p className="rounded-md bg-red-50 p-4 text-sm text-red-700" role="alert">
          {customers.error.message}. Start it with <code>docker compose up</code>.
        </p>
      )}
    </main>
  );
}
