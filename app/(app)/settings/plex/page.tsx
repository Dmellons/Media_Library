import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { addPlexPast, declineRequest, setHouseholdPlex, setPlexAccount, syncPlex } from "@/app/actions";
import { Poster } from "@/components/poster";
import { RefreshWhile } from "@/components/refresh-while";
import { Submit } from "@/components/submit";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, Empty, FIELD, PageTitle, SectionTitle } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { KIND_LABELS, agoLabel } from "@/lib/labels";
import { plexAccounts, plexConfigured } from "@/lib/plex";
import { plexOverview } from "@/lib/plex-sync";
import { firstName } from "@/lib/queries";

export const metadata: Metadata = { title: "Plex" };

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export default async function PlexSettings() {
  const user = await requireUser();
  if (user.role !== "admin") notFound();
  const configured = plexConfigured();
  const { lastGood, error, running, requests, households, people } = await plexOverview();
  const accounts = configured && people.length > 0 ? await plexAccounts().catch(() => null) : null;
  const changes = lastGood
    ? [
        lastGood.added && `${lastGood.added.toLocaleString("en-US")} added`,
        lastGood.removed && `${lastGood.removed.toLocaleString("en-US")} removed`,
        lastGood.requestsFulfilled && `${count(lastGood.requestsFulfilled, "request")} fulfilled`,
        lastGood.watched && `${lastGood.watched.toLocaleString("en-US")} marked as watched`,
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
              <p className="text-sm text-muted">
                Synced {agoLabel(lastGood.finishedAt!)} · {changes.length ? changes.join(", ") : "nothing new"}
              </p>
            )}
            {running && <p className="text-sm text-muted">A large library takes a minute or two. You can leave this page.</p>}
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
          <p className="text-sm text-muted">The daily refresh also syncs it.</p>
        </div>
        {lastGood && lastGood.unmatched.length > 0 && (
          <details className={`${CARD} px-4`}>
            <summary className="min-h-12 cursor-pointer py-3 font-medium">{count(lastGood.unmatched.length, "item")} could not be matched</summary>
            <p className="pb-2 text-sm text-muted">These don&apos;t show in the app. Choosing “Fix match” on them in Plex usually sorts it out.</p>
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
            <ul className="divide-y divide-line border-b border-line">
              {requests.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-3">
                  <Link href={`/title/${r.titleId}`} prefetch={false} className="flex min-w-0 flex-1 items-center gap-3">
                    <Poster name={r.name} url={r.posterUrl} sizes="44px" className="w-11" />
                    <div className="min-w-0">
                      <div className="font-semibold">{r.name}</div>
                      <div className="text-sm text-muted">
                        {[KIND_LABELS[r.kind], r.year].filter(Boolean).join(" · ")}
                        <br />
                        {firstName(r.requestedBy)}, {agoLabel(r.createdAt)}
                      </div>
                    </div>
                  </Link>
                  <form action={declineRequest}>
                    <input type="hidden" name="requestId" value={r.id} />
                    <Submit aria-label={`Decline the request for ${r.name}`} className="min-h-11 px-2 text-sm text-muted underline">
                      Decline
                    </Submit>
                  </form>
                </li>
              ))}
            </ul>
            <p className="text-sm text-muted">A request closes by itself at the first sync after the title is added.</p>
          </>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle>Who watches from it</SectionTitle>
        <ul className="divide-y divide-line border-b border-line">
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

      {people.length > 0 && configured && (
        <section className="flex flex-col gap-3">
          <SectionTitle>What people watch</SectionTitle>
          <p className="text-muted">
            Say which Plex account each person uses, and each sync brings what they watched into their own library: films are finished and shows move on. It never moves anybody back or
            touches a rating.
          </p>
          {!accounts ? (
            <p role="alert" className={`${CARD} px-4 py-3`}>
              Plex did not list its accounts just now. Try again in a minute.
            </p>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {people.map((p) => (
                <li key={p.id} className="flex flex-col gap-2 py-4">
                  <form action={setPlexAccount} className="flex flex-col gap-1">
                    <input type="hidden" name="userId" value={p.id} />
                    <label htmlFor={`account-${p.id}`} className="font-semibold">
                      {p.name}
                    </label>
                    <div className="flex gap-2">
                      <select key={p.plexAccountId} id={`account-${p.id}`} name="account" defaultValue={p.plexAccountId ?? ""} className={`${FIELD} min-w-0`}>
                        <option value="">Not linked</option>
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                        {p.plexAccountId && !accounts.some((a) => a.id === p.plexAccountId) && <option value={p.plexAccountId}>An account that is gone</option>}
                      </select>
                      <Submit className={`${BUTTON_QUIET} min-h-12 shrink-0`}>Save</Submit>
                    </div>
                  </form>
                  {p.plexAccountId && (
                    <form action={addPlexPast}>
                      <input type="hidden" name="userId" value={p.id} />
                      <Submit disabled={running} aria-label={`Also add what ${p.name} watched before being linked`} className="min-h-11 text-left text-sm text-muted underline">
                        Also add everything watched before now
                      </Submit>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-muted">
            Two people who watch on the same account can both be linked to it. For anyone but the server&apos;s owner, Plex says only that a film was played, so it is marked as in progress
            and Tonight asks whether it was finished.
          </p>
        </section>
      )}
    </div>
  );
}
