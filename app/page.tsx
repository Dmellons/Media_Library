import { Suspense } from "react";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCurrentUser } from "@/lib/auth";

const ERRORS: Record<string, string> = {
  cancelled: "Sign-in was cancelled.",
  expired: "That sign-in attempt expired. Please try again.",
  google: "Google could not complete the sign-in. Please try again.",
  unverified: "Your Google account's email address is not verified.",
  signups_closed: "This library is invite-only, and that Google account has not been invited.",
};

const STATUS_LABELS: [string, string][] = [
  ["queued", "Queued"],
  ["in_progress", "In progress"],
  ["finished", "Finished"],
  ["none", "In library"],
];

// Who is signed in is only known per request, so the page streams in behind a
// placeholder rather than being prerendered.
export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<main className="flex flex-1 items-center justify-center text-muted">Loading…</main>}>
      <HomeContent searchParams={searchParams} />
    </Suspense>
  );
}

async function HomeContent({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const user = await getCurrentUser();
  const error = (await searchParams).error;
  const message = typeof error === "string" ? ERRORS[error] : undefined;

  if (!user) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 py-16 text-center">
        <h1 className="font-display text-4xl font-bold">Media Library</h1>
        <p className="max-w-sm text-muted">
          Everything you watch and play, where it&apos;s available, and what to pick next.
        </p>
        {message && (
          <p role="alert" className="max-w-sm rounded-lg border border-line-strong bg-surface px-4 py-3 text-sm">
            {message}
          </p>
        )}
        <a
          href="/api/auth/google"
          className="inline-flex min-h-12 items-center rounded-lg bg-accent px-6 font-semibold text-on-accent"
        >
          Sign in with Google
        </a>
      </main>
    );
  }

  const rows = await db
    .select({ status: sql<string>`coalesce(${schema.entries.status}::text, 'none')`, count: sql<number>`count(*)::int` })
    .from(schema.entries)
    .where(eq(schema.entries.userId, user.id))
    .groupBy(schema.entries.status);
  const counts = new Map(rows.map((r) => [r.status, r.count]));

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-4 py-8">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold">Media Library</h1>
          <p className="text-muted">Signed in as {user.name}</p>
        </div>
        <form action="/api/auth/signout" method="post">
          <button className="min-h-11 rounded-lg border border-line-strong px-4 text-sm">Sign out</button>
        </form>
      </header>

      <section aria-label="Your library" className="grid grid-cols-2 gap-3">
        {STATUS_LABELS.map(([key, label]) => (
          <div key={key} className="rounded-xl bg-surface p-4">
            <div className="font-display text-3xl font-bold">{counts.get(key) ?? 0}</div>
            <div className="text-sm text-muted">{label}</div>
          </div>
        ))}
      </section>

      <p className="text-sm text-muted">
        Your library came across from Watchlist. The Tonight, Library, Shelf and Discover screens are being built.
      </p>
    </main>
  );
}
