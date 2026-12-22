import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { addTitle } from "@/app/actions";
import { Poster } from "@/components/poster";
import { Submit } from "@/components/submit";
import { AskForm, AskedFor, FindingSuggestions, ForYou } from "@/components/suggestions";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, Empty, FIELD, PageTitle, ServiceBadges, Tag } from "@/components/ui";
import { aiConfigured } from "@/lib/ai";
import { requireUser } from "@/lib/auth";
import { KIND_LABELS, STATUS_LABELS, copyLabel } from "@/lib/labels";
import { searchEverything, type SearchResult } from "@/lib/search";
import { ASK_LENGTH } from "@/lib/taste";

export const metadata: Metadata = { title: "Discover" };

function openHref(r: SearchResult): string {
  if (r.titleId) return `/title/${r.titleId}`;
  return `/discover/open?${new URLSearchParams({ kind: r.kind, source: r.source, sourceId: r.sourceId, name: r.name })}`;
}

export default async function Discover({ searchParams }: PageProps<"/discover">) {
  const user = await requireUser();
  const params = await searchParams;
  const one = (name: string) => {
    const raw = params[name];
    return (Array.isArray(raw) ? raw[0] : (raw ?? "")).trim();
  };
  const q = one("q").slice(0, 100);
  const asked = one("asked").slice(0, ASK_LENGTH);
  const outcome = q.length >= 2 ? await searchEverything(user, q) : null;

  return (
    <div className="flex flex-col gap-6">
      <PageTitle>Discover</PageTitle>

      <form action="/discover" role="search" className="flex flex-col gap-2">
        <label htmlFor="q" className="text-[13px] text-muted">
          Search movies, shows and video games
        </label>
        <div className="flex gap-2">
          <input id="q" type="search" name="q" defaultValue={q} enterKeyHint="search" className={`${FIELD} min-h-[52px] text-[17px]`} />
          <button className={`${BUTTON_PRIMARY} min-h-[52px] shrink-0`}>Search</button>
        </div>
      </form>

      {outcome?.failed.map((what) => (
        <p key={what} role="alert" className={`${CARD} border border-line-strong px-4 py-3 text-sm`}>
          The search for {what} could not be reached just now, so those are missing below.
        </p>
      ))}

      {outcome && outcome.results.length === 0 && outcome.failed.length === 0 && <Empty>Nothing found for “{q}”.</Empty>}

      {outcome && outcome.results.length > 0 && (
        <>
          <ul className="flex flex-col gap-2.5">
            {outcome.results.map((r) => {
              const isGame = r.kind === "video_game";
              const owned = [
                ...new Set(r.copies.map(copyLabel)),
                ...(r.onPlex ? ["Plex"] : []),
              ];
              return (
                <li key={`${r.source}:${r.kind}:${r.sourceId}`} className={`${CARD} flex flex-col gap-3 p-3 md:flex-row md:items-center md:gap-5 md:p-4`}>
                  <Link href={openHref(r)} prefetch={false} className="flex min-w-0 flex-1 items-center gap-3 md:gap-5">
                    <Poster name={r.name} url={r.posterUrl} sizes="56px" className="w-14" />
                    <div className="min-w-0">
                      <div className="font-semibold md:text-base">{r.name}</div>
                      <div className="text-[13px] text-muted">
                        {KIND_LABELS[r.kind]}
                        {r.year ? ` · ${r.year}` : ""}
                      </div>
                    </div>
                  </Link>
                  <div className="grid grid-cols-2 gap-3 md:w-[420px] md:shrink-0">
                    <div>
                      <div className="text-xs font-semibold tracking-wider text-muted uppercase">Owned</div>
                      {owned.length ? (
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {owned.map((o) => (
                            <Tag key={o}>{o}</Tag>
                          ))}
                        </div>
                      ) : (
                        <div className="text-sm text-muted">Not owned</div>
                      )}
                    </div>
                    <div>
                      <div className="text-xs font-semibold tracking-wider text-muted uppercase">{isGame ? "Included with" : "Streaming on"}</div>
                      {r.services.length ? (
                        <div className="mt-1">
                          <ServiceBadges services={r.services.slice(0, 5)} />
                        </div>
                      ) : (
                        <div className="text-sm text-muted">{isGame ? "No subscription" : "Not streaming"}</div>
                      )}
                    </div>
                  </div>
                  {r.tracked ? (
                    <Link href={openHref(r)} className={`${BUTTON_QUIET} md:w-36 md:shrink-0`}>
                      {STATUS_LABELS[r.status ?? "none"]}
                    </Link>
                  ) : (
                    <form action={addTitle} className="md:w-36 md:shrink-0">
                      <input type="hidden" name="kind" value={r.kind} />
                      <input type="hidden" name="source" value={r.source} />
                      <input type="hidden" name="sourceId" value={r.sourceId} />
                      <input type="hidden" name="name" value={r.name} />
                      <input type="hidden" name="status" value="queued" />
                      <Submit className={`${BUTTON_PRIMARY} w-full`}>Add to queue</Submit>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="text-[13px] text-muted">
            A logo with a gold ring is a service your household pays for. A faded one carries the title, but you don&apos;t subscribe. Open a result to see the services by name. Open a result to
            add a copy you own, or to give it a different status.
          </p>
        </>
      )}

      {q && !outcome && <p className="text-muted">Type at least two letters.</p>}

      {!q && (
        <>
          {aiConfigured() && <AskForm asked={asked} problem={one("problem")} />}
          {asked && !one("problem") ? (
            <AskedFor user={user} asked={asked} />
          ) : (
            <Suspense fallback={<FindingSuggestions />}>
              <ForYou user={user} kind={one("kind")} nothingNew={one("more") === "none"} unreachable={one("more") === "unreachable"} />
            </Suspense>
          )}
        </>
      )}
    </div>
  );
}
