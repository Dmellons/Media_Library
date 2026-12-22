import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { declineRequest, setHouseholdPlex, syncPlex } from "@/app/actions";
import { Poster } from "@/components/poster";
import { RefreshWhile } from "@/components/refresh-while";
import { Submit } from "@/components/submit";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, Empty, PageTitle, SectionTitle } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { KIND_LABELS, agoLabel } from "@/lib/labels";
import { plexConfigured } from "@/lib/plex";
import { plexOverview } from "@/lib/plex-sync";
import { firstName } from "@/lib/queries";

export const metadata: Metadata = { title: "Plex" };

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export default async function PlexSettings() {
  const user = await requireUser();
  if (user.role !== "admin") notFound();
  const configured = plexConfigured();
  const { lastGood, error, running, requests, households } = await plexOverview();
  const changes = lastGood
    ? [
        lastGood.added && `${lastGood.added.toLocaleString("en-US")} added`,
        lastGood.removed && `${lastGood.removed.toLocaleString("en-US")} removed`,
        lastGood.requestsFulfilled && `${count(lastGood.requestsFulfilled, "request")} fulfilled`,
      ].filter(Boolean)
    : [];

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <RefreshWhile active={running} />
      <div>
        <Link href="/settings" className="inline-flex min-h-11 items-center text-muted underline">
          Settings
        </Link>
        <PageTitle>Plex</PageTitle>
      </div>

      <section className="flex flex-col gap-3">
        <SectionTitle>Library</SectionTitle>
        <div className={`${CARD} flex flex-col items-start gap-3 p-4`}>
          <div role="status">
            <p className="font-semibold">
              {running ? "Syncing now…" : lastGood ? `${count(lastGood.onPlex, "title")} on Plex` : "Not synced yet"}
            </p>
            {lastGood && !running && (
              <p className="text-[13px] text-muted">
                Synced {agoLabel(lastGood.finishedAt!)} · {changes.length ? changes.join(", ") : "nothing new"}
              </p>
            )}
            {running && <p className="text-[13px] text-muted">A large library takes a minute or two. You can leave this page.</p>}
          </div>
          {!configured && <p className="text-ink-soft">To connect the server, set PLEX_SERVER_BASE_URL and PLEX_TOKEN in .env and restart the app.</p>}
          {configured && error && !running && (
            <p role="alert" className="text-ink-soft">
              The last sync failed. {error}
            </p>
          )}
          {configured && (
            <form action={syncPlex}>
              <Submit disabled={running} className={`${BUTTON_PRIMARY} disabled:opacity-60`}>
                Sync now
              </Submit>
            </form>
          )}
          <p className="text-[13px] text-muted">The daily refresh also syncs it.</p>
        </div>
        {lastGood && lastGood.unmatched.length > 0 && (
          <details className={`${CARD} px-4`}>
            <summary className="min-h-12 cursor-pointer py-3 font-medium">{count(lastGood.unmatched.length, "item")} could not be matched</summary>
            <p className="pb-2 text-[13px] text-muted">These don&apos;t show in the app. Choosing “Fix match” on them in Plex usually sorts it out.</p>
            <ul className="divide-y divide-line pb-2">
              {lastGood.unmatched.slice(0, 200).map((item, i) => (
                <li key={i} className="py-2 text-ink-soft">
                  {item.name}
                  {item.year ? ` (${item.year})` : ""}
                </li>
              ))}
              {lastGood.unmatched.length > 200 && <li className="py-2 text-muted">and {lastGood.unmatched.length - 200} more</li>}
            </ul>
          </details>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle>Requests</SectionTitle>
        {requests.length === 0 ? (
          <Empty>No open requests.</Empty>
        ) : (
          <>
            <ul className={`${CARD} divide-y divide-line px-4`}>
              {requests.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-3">
                  <Link href={`/title/${r.titleId}`} prefetch={false} className="flex min-w-0 flex-1 items-center gap-3">
                    <Poster name={r.name} url={r.posterUrl} sizes="44px" className="w-11" />
                    <div className="min-w-0">
                      <div className="font-semibold">{r.name}</div>
                      <div className="text-[13px] text-muted">
                        {[KIND_LABELS[r.kind], r.year].filter(Boolean).join(" · ")}
                        <br />
                        {firstName(r.requestedBy)}, {agoLabel(r.createdAt)}
                      </div>
                    </div>
                  </Link>
                  <form action={declineRequest}>
                    <input type="hidden" name="requestId" value={r.id} />
                    <Submit aria-label={`Decline the request for ${r.name}`} className="min-h-11 px-2 text-[13px] text-muted underline">
                      Decline
                    </Submit>
                  </form>
                </li>
              ))}
            </ul>
            <p className="text-[13px] text-muted">A request closes by itself at the first sync after the title is added.</p>
          </>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle>Who watches from it</SectionTitle>
        <ul className={`${CARD} divide-y divide-line px-4`}>
          {households.map((h) => (
            <li key={h.id} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1">{h.name}</span>
              <form action={setHouseholdPlex}>
                <input type="hidden" name="householdId" value={h.id} />
                <input type="hidden" name="on" value={String(!h.hasPlex)} />
                <Submit aria-pressed={h.hasPlex} aria-label={`${h.name} uses Plex`} className={h.hasPlex ? BUTTON_PRIMARY : BUTTON_QUIET}>
                  {h.hasPlex ? "On" : "Off"}
                </Submit>
              </form>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
