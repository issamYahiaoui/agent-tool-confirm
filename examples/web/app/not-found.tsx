import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-24">
      <h1 className="text-5xl tracking-tight">Not found</h1>
      <p className="text-fg-2">There is no page at this address.</p>
      <Link
        href="/"
        className="inline-flex min-h-11 items-center rounded-full border border-fg bg-fg px-5 text-[15px] font-medium text-on-fg"
      >
        Back to the approve card
      </Link>
    </main>
  );
}
