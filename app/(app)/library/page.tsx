import type { Metadata } from "next";
import Link from "next/link";
import { Poster } from "@/components/poster";
import { BUTTON_QUIET, Chip, ChipRow, Empty, FIELD, PageTitle } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { KIND_LABELS, SCOPES, STATUS_LABELS, metaLine, type Kind, type Scope } from "@/lib/labels";
import { LIBRARY_PAGE, libraryCounts, libraryRows, whereLine, type LibrarySort } from "@/lib/queries";

export const metadata: Metadata = { title: "Library" };

const KINDS: [Kind | "all", string][] = [
  ["all", "Everything"],
  ["movie", "Movies"],
  ["tv", "Shows"],
  ["video_game", "Video games"],
  ["board_game", "Board games"],
  ["book", "Books"],
  ["comic", "Comics"],
];
const SORTS: [LibrarySort, string][] = [
  ["recent", "Recent"],
  ["name", "A to Z"],
  ["rating", "Rating"],
];

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function Library({ searchParams }: PageProps<"/library">) {
  const user = await requireUser();
  const params = await searchParams;
  const kind = KINDS.some(([k]) => k === one(params.kind)) && one(params.kind) !== "all" ? (one(params.kind) as Kind) : undefined;
  const sort = SORTS.some(([s]) => s === one(params.sort)) ? (one(params.sort) as LibrarySort) : "recent";
  const q = (one(params.q) ?? "").trim().slice(0, 100);
  const shown = Math.min(Math.max(Number(one(params.n)) || LIBRARY_PAGE, LIBRARY_PAGE), 600);

  const counts = await libraryCounts(user, kind);
  // Open on the first scope that has anything in it.
  const requested = SCOPES.find((s) => s === one(params.scope));
  const scope: Scope = requested ?? SCOPES.find((s) => counts[s] > 0) ?? "queued";
  const rows = await libraryRows(user, { scope, kind, q, sort, limit: shown });
  const more = rows.length > shown;

  const href = (change: Record<string, string | undefined>) => {
    const next = { scope, kind, sort: sort === "recent" ? undefined : sort, q: q || undefined, ...change };
    const query = new URLSearchParams(Object.entries(next).filter((e): e is [string, string] => Boolean(e[1])));
    return `/library${query.size ? `?${query}` : ""}`;
  };

  return (
    <div className="flex flex-col gap-5">
      <PageTitle>Library</PageTitle>

      <form action="/library" role="search">
        <input type="hidden" name="scope" value={scope} />
        {kind && <input type="hidden" name="kind" value={kind} />}
        <label htmlFor="library-q" className="sr-only">
          Search your library
        </label>
        <input id="library-q" type="search" name="q" defaultValue={q} placeholder="Search your library" className={FIELD} />
      </form>

      <ChipRow label="Status">
        {SCOPES.filter((s) => counts[s] > 0 || s === scope || s === "queued").map((s) => (
          <Chip key={s} href={href({ scope: s })} active={s === scope}>
            {STATUS_LABELS[s]} · {counts[s]}
          </Chip>
        ))}
      </ChipRow>

      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <ChipRow label="Kind">
          {KINDS.map(([k, label]) => (
            <Chip key={k} href={href({ kind: k === "all" ? undefined : k })} active={(kind ?? "all") === k}>
              {label}
            </Chip>
          ))}
        </ChipRow>
        <ChipRow label="Sort by">
          {SORTS.map(([s, label]) => (
            <Chip key={s} href={href({ sort: s === "recent" ? undefined : s })} active={sort === s}>
              {label}
            </Chip>
          ))}
        </ChipRow>
      </div>

      {rows.length === 0 ? (
        <Empty>
          {q ? `Nothing ${STATUS_LABELS[scope].toLowerCase()} matches “${q}”.` : `Nothing here yet.`}{" "}
          <Link href={q ? `/discover?q=${encodeURIComponent(q)}` : "/discover"} className="text-accent underline">
            {q ? "Search everything for it" : "Find something to add"}
          </Link>
        </Empty>
      ) : (
        <ul className="divide-y divide-line border-t-[3px] border-ink lg:grid lg:grid-cols-2 lg:gap-x-10 lg:divide-y-0">
          {rows.slice(0, shown).map((r) => {
            const where = whereLine(r.where);
            const progress = r.kind === "tv" && r.season ? ` · S${r.season}${r.episode ? ` E${r.episode}` : ""}` : "";
            return (
              <li key={r.id} className="min-w-0 lg:border-b lg:border-line">
                <Link href={`/title/${r.id}`} className="flex min-h-[84px] items-center gap-4 py-2.5">
                                    <div className="min-w-0 flex-1">
                    <div className="truncate text-xl leading-tight font-extrabold tracking-tight">
                      {r.name}
                      {r.isFavorite && <span className="text-accent"> ★<span className="sr-only"> favourite</span></span>}
                    </div>
                    <div className="truncate text-[15px] text-muted">
                      {metaLine(r)}
                      {progress}
                    </div>
                    {where && <div className="truncate text-[15px] text-ink-soft">{where}</div>}
                  </div>
                  {r.rating && <div className="shrink-0 text-[15px] font-bold text-ink-soft">{r.rating} / 10</div>}
                  <Poster name={r.name} url={r.posterUrl} sizes="44px" className="w-11" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {more && (
        <Link href={href({ n: String(shown + LIBRARY_PAGE) })} scroll={false} className={`${BUTTON_QUIET} self-center`}>
          Show more
        </Link>
      )}

      {scope === "none" && (
        <p className="text-sm text-muted">
          “In library” holds things you own but have no plans for yet, such as imported Steam games.
          {kind ? "" : ` ${KIND_LABELS.video_game}s usually fill it.`}
        </p>
      )}
    </div>
  );
}
