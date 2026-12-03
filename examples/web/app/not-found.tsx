import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="wrap py-[88px]">
      <h1>Not found</h1>
      <p className="mt-3 text-fg-2">There is no page at this address.</p>
      <Link href="/" className="btn mt-6">
        Back to the approve card
      </Link>
    </main>
  );
}
