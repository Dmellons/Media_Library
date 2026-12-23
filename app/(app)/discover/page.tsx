import type { Metadata } from "next";
import { Suspense } from "react";
import { PoweredByBgg } from "@/components/bgg";
import { SearchResult } from "@/components/search-result";
import { AskForm, AskedFor, FindingSuggestions, ForYou } from "@/components/suggestions";
import { BUTTON_PRIMARY, CARD, Chip, ChipRow, Empty, FIELD, PageTitle, SectionTitle } from "@/components/ui";
import { aiConfigured } from "@/lib/ai";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { bggConfigured } from "@/lib/bgg";
import { searchBoardShelf, searchEverything, type SearchPart } from "@/lib/search";
import { ASK_LENGTH } from "@/lib/taste";

export const metadata: Metadata = { title: "Discover" };

const PARTS: [SearchPart | undefined, string][] = [
  [undefined, "Everything"],
  ["screen", "Movies and shows"],
  ["games", "Video games"],
  ["board", "Board games"],
];

/** BoardGameGeek's answer takes a few seconds, so it arrives after the rest of the page. */
async function BoardGames({ user, q, most }: { user: CurrentUser; q: string; most: number }) {
  const results = await searchBoardShelf(user, q, most);
  if (!results) {
    return (
      <p role="alert" className={`${CARD} border border-line-strong px-4 py-3 text-sm`}>
        BoardGameGeek could not be reached just now, so board games are missing.
      </p>
    );
  }
  return (
    <>
      {results.length === 0 ? (
        <Empty>No board games found for “{q}”.</Empty>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {results.map((r) => (
            <SearchResult key={r.sourceId} result={r} />
          ))}
        </ul>
      )}
      <PoweredByBgg />
    </>
  );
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
  const board = bggConfigured();
  const parts = PARTS.filter(([part]) => part !== "board" || board);
  const only = parts.find(([part]) => part && part === one("in"))?.[0];
  const outcome = q.length >= 2 ? (only === "board" ? { results: [], failed: [] } : await searchEverything(user, q, only)) : null;

  return (
    <div className="flex flex-col gap-6">
      <PageTitle>Discover</PageTitle>

      <form action="/discover" role="search" className="flex flex-col gap-2">
        <label htmlFor="q" className="text-[13px] text-muted">
          {board ? "Search movies, shows, video games and board games" : "Search movies, shows and video games"}
        </label>
        {only && <input type="hidden" name="in" value={only} />}
        <div className="flex gap-2">
          <input key={q} id="q" type="search" name="q" defaultValue={q} enterKeyHint="search" className={`${FIELD} min-h-[52px] text-[17px]`} />
          <button className={`${BUTTON_PRIMARY} min-h-[52px] shrink-0`}>Search</button>
        </div>
      </form>

      {outcome && (
        <ChipRow label="Kind">
          {parts.map(([part, label]) => (
            <Chip key={label} href={`/discover?${new URLSearchParams({ q, ...(part && { in: part }) })}`} active={part === only}>
              {label}
            </Chip>
          ))}
        </ChipRow>
      )}

      {outcome?.failed.map((what) => (
        <p key={what} role="alert" className={`${CARD} border border-line-strong px-4 py-3 text-sm`}>
          The search for {what} could not be reached just now, so those are missing below.
        </p>
      ))}

      {outcome && outcome.results.length === 0 && only !== "board" && outcome.failed.length === 0 && <Empty>{board && !only ? `No movies, shows or video games found for “${q}”.` : `Nothing found for “${q}”.`}</Empty>}

      {outcome && outcome.results.length > 0 && (
        <>
          <ul className="flex flex-col gap-2.5">
            {outcome.results.map((r) => (
              <SearchResult key={`${r.source}:${r.kind}:${r.sourceId}`} result={r} />
            ))}
          </ul>
          <p className="text-[13px] text-muted">
            A logo with a gold ring is a service your household pays for. A faded one carries the title, but you don&apos;t subscribe. Open a result to see the services by name, to
            add a copy you own, or to give it a different status.
          </p>
        </>
      )}

      {outcome && board && (!only || only === "board") && (
        <section className="flex flex-col gap-3">
          {!only && <SectionTitle>Board games</SectionTitle>}
          {/* The key brings the "searching" line back for each new search. */}
          <Suspense key={`${q}:${only}`} fallback={<p role="status" className="text-muted">Searching BoardGameGeek…</p>}>
            <BoardGames user={user} q={q} most={only ? 20 : 6} />
          </Suspense>
        </section>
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
