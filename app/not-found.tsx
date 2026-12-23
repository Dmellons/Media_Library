import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";

export const metadata: Metadata = { title: "Not found" };

export default async function NotFound() {
  // Rendered for each request, not at build time: the security policy only runs
  // scripts that carry the request's own nonce (proxy.ts).
  await connection();
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 py-16 text-center">
      <h1 className="font-display text-3xl font-bold">Page not found</h1>
      <p className="max-w-sm text-muted">There is nothing at this address. It may have been removed.</p>
      <Link href="/" className="inline-flex min-h-12 items-center rounded-lg bg-accent px-6 font-semibold text-on-accent">
        Go to Tonight
      </Link>
    </main>
  );
}
