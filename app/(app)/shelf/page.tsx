import type { Metadata } from "next";
import Link from "next/link";
import { Bookcase, type ShelfBay, type ShelfItem } from "@/components/bookcase";
import { ShelfFilterBar } from "@/components/shelf-filter";
import { BUTTON_PRIMARY, BUTTON_QUIET, Chip, ChipRow, Empty, PageTitle, SectionTitle } from "@/components/ui";
import { aiConfigured } from "@/lib/ai";
import { requireUser } from "@/lib/auth";
import { KIND_LABELS, STATUS_LABELS, copyLabel, dateLabel, isReading, photoUrl, playersLabel, playTimeLabel, runtimeLabel } from "@/lib/labels";
import { colorsOf } from "@/lib/palette";
import { readColorsLater } from "@/lib/poster-colors";
import { firstName, getHousehold, shelf, type ShelfCopy } from "@/lib/queries";
import { filterOptions, isFiltering, matches, readFilter, writeFilter, type Filterable } from "@/lib/shelf-filter";
import { spineOf } from "@/lib/spine";
import { lentOut } from "@/lib/things";
import { markReturned } from "@/app/shelf-actions";
import { Submit } from "@/components/submit";

export const metadata: Metadata = { title: "Shelf" };

/** How many of each kind stand on the page that shows every shelf. */
const SHELF_START = 40;

type Section = "discs" | "games" | "board" | "reading";
const READING_FORMATS = ["hardcover", "paperback", "ebook", "audiobook", "comic_issue", "graphic_novel"];
const isBookCopy = (c: ShelfCopy) => isReading(c.kind) || READING_FORMATS.includes(c.format);
/** "Saga #2" before "Saga #10", which the database's order does not do. */
const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const PLAYER_FILTERS: [string, string, (min: number, max: number) => boolean][] = [
  ["any", "Any", () => true],
  ["2", "2", (min, max) => min <= 2 && max >= 2],
  ["4", "4", (min, max) => min <= 4 && max >= 4],
  ["6", "6+", (_min, max) => max >= 6],
];

/** One row per title, carrying every format the household has it in. */
function byTitle(copies: ShelfCopy[]) {
  const groups = new Map<string, { first: ShelfCopy; formats: string[] }>();
  // The one that stands on the shelf is a disc or a book before a download.
  for (const c of [...copies].sort((a, b) => Number(a.medium === "digital") - Number(b.medium === "digital"))) {
    const key = c.titleId ?? c.copyId;
    const group = groups.get(key) ?? { first: c, formats: [] };
    const label = copyLabel(c);
    if (!group.formats.includes(label)) group.formats.push(label);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => byName.compare(a.first.name ?? a.first.label ?? "", b.first.name ?? b.first.label ?? ""));
}

const nameOf = (c: ShelfCopy) => c.name ?? c.label ?? "Unidentified";
const filterable = ({ first: c, formats }: ReturnType<typeof byTitle>[number]): Filterable => ({ name: nameOf(c), authors: c.details?.authors, formats, genres: c.genres ?? [], status: c.myStatus });

export default async function Shelf({ searchParams }: PageProps<"/shelf">) {
  const user = await requireUser();
  const params = await searchParams;
  const [{ copies, plays }, household, lent] = await Promise.all([shelf(user), getHousehold(user.householdId), lentOut(user)]);

  const groups: Record<Section, ReturnType<typeof byTitle>> = {
    discs: byTitle(copies.filter((c) => ["bluray_4k", "bluray", "dvd"].includes(c.format) || (c.kind !== "video_game" && !isReading(c.kind) && c.format === "digital_other"))),
    games: byTitle(copies.filter((c) => c.kind === "video_game" || ["game_disc", "game_cartridge", "steam", "xbox", "playstation", "switch", "epic", "gog"].includes(c.format))),
    board: byTitle(copies.filter((c) => c.format === "board_game")),
    reading: byTitle(copies.filter(isBookCopy)),
  };
  const sections: [Section, string][] = [
    ["discs", "Movies and shows"],
    ["games", "Video games"],
    ["board", "Board games"],
    ["reading", "Books and comics"],
  ];
  const filled = sections.filter(([s]) => groups[s].length > 0);
  // Every shelf at once, or one of them in full.
  const show = filled.find(([s]) => s === params.show)?.[0];
  const asList = params.view === "list";
  const players = PLAYER_FILTERS.find(([id]) => id === params.players) ?? PLAYER_FILTERS[0];
  const pull = typeof params.pull === "string" ? params.pull : undefined;
  const total = sections.reduce((n, [s]) => n + groups[s].length, 0);

  const filter = readFilter(params);
  const filtering = isFiltering(filter);

  // Things to pick up come before downloads, which have no case of their own.
  const onShelf = (s: Section) => [...groups[s]].sort((a, b) => Number(a.first.medium === "digital") - Number(b.first.medium === "digital"));
  const inSection = (s: Section) => {
    if (s !== "board" || show !== "board" || players[0] === "any") return onShelf(s);
    // An expansion is not something to play by itself.
    return onShelf(s).filter(({ first: { details: d } }) => !d?.isExpansion && players[2](d?.minPlayers ?? 1, d?.maxPlayers ?? d?.minPlayers ?? 99));
  };
  const rowsOf = (s: Section) => inSection(s).filter((row) => matches(filterable(row), filter));

  const item = ({ first: c, formats }: ReturnType<typeof byTitle>[number]): ShelfItem => {
    const name = nameOf(c);
    const colors = colorsOf({ name, posterUrl: c.posterUrl, posterColors: c.posterColors });
    const played = c.titleId ? plays.get(c.titleId) : undefined;
    const facts: [string, string | null | undefined | false][] = [
      ["Yours", c.format === "board_game" ? c.edition : [formats.join(", "), c.edition].filter(Boolean).join(" · ")],
      ["By", isReading(c.kind) && c.details?.authors?.join(", ")],
      ["Players", playersLabel(c.details)?.replace(/ players?$/, "")],
      ["Takes", c.kind === "board_game" && playTimeLabel(c)],
      ["Played", c.kind === "board_game" && !c.details?.isExpansion && (played ? `${played.count} ${played.count === 1 ? "time" : "times"}` : "Not yet")],
      ["In", c.boxName],
      ["Lent to", c.lentTo],
      ["Status", c.myStatus && STATUS_LABELS[c.myStatus]],
    ];
    return {
      key: c.titleId ?? c.copyId,
      name,
      meta: c.titleId ? [c.details?.isExpansion ? "Expansion" : KIND_LABELS[c.kind!], c.year, c.kind === "movie" && runtimeLabel(c.runtimeMinutes)].filter(Boolean).join(" · ") : "Not matched to a title yet",
      posterUrl: c.posterUrl ?? (c.photoIds[0] ? photoUrl(c.photoIds[0]) : null),
      fullUrl: c.details?.imageUrl,
      square: c.format === "board_game",
      color: colors.tint,
      spine: spineOf({ name, kind: c.kind, format: c.format, platform: c.platform, pages: c.details?.pages, cover: colors.main }),
      facts: facts.filter((f): f is [string, string] => Boolean(f[1])),
      href: c.titleId ? `/title/${c.titleId}` : `/shelf/match/${c.copyId}`,
      action: c.titleId ? "Open" : "Find it",
    };
  };

  const href = (change: { show?: Section; view?: string; players?: string }, kept = filter) => {
    const next = { show, view: asList ? "list" : undefined, players: show === "board" && players[0] !== "any" ? players[0] : undefined, ...change };
    const query = new URLSearchParams(Object.entries(next).filter((e): e is [string, string] => Boolean(e[1])));
    writeFilter(query, kept);
    return `/shelf${query.size ? `?${query}` : ""}`;
  };

  // Another shelf has formats and genres of its own.
  const elsewhere = { ...filter, format: [], genre: [] };

  const shown = show ? [show] : filled.map(([s]) => s);
  const options = filterOptions(shown.flatMap(inSection).map(filterable), filter);
  const bays: ShelfBay[] = shown.map((s) => {
    const rows = rowsOf(s);
    // The one to pull out has to be standing there.
    const start = rows.slice(0, SHELF_START);
    const wanted = !show && pull ? rows.slice(SHELF_START).find(({ first }) => (first.titleId ?? first.copyId) === pull) : undefined;
    return { id: s, name: sections.find(([id]) => id === s)![1], count: rows.length, href: show ? undefined : href({ show: s }), items: (show ? rows : wanted ? [...start, wanted] : start).map(item) };
  });
  const standing = bays.filter((b) => b.items.length > 0);
  readColorsLater(copies.flatMap((c) => (c.titleId ? [{ id: c.titleId, posterUrl: c.posterUrl, posterColors: c.posterColors }] : [])));

  const others = household.members.filter((m) => m.id !== user.id).map((m) => firstName(m.name));

  return (
    <div className="flex flex-col gap-3 md:gap-5">
      <div className="flex items-center justify-between gap-4 md:items-end">
        <PageTitle>Shelf</PageTitle>
        <Link href="/shelf/scan" className={BUTTON_PRIMARY}>
          {aiConfigured() ? "Scan a barcode or cover" : "Scan a barcode"}
        </Link>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-6">
        <p className="text-muted">
          {total} {total === 1 ? "thing" : "things"}
          {others.length > 0 && `, shared with ${others.join(" and ")}`}
        </p>
        {total > 0 && (
          <div role="group" aria-label="View" className="flex gap-5">
            <Chip href={href({ view: undefined })} active={!asList}>
              On the shelf
            </Chip>
            <Chip href={href({ view: "list" })} active={asList}>
              A to Z
            </Chip>
          </div>
        )}
      </div>

      {total > 0 && <ShelfFilterBar filter={filter} options={options} count={bays.reduce((n, b) => n + b.count, 0)} />}

      {/* With every shelf in view, each one leads to the rest of itself. */}
      {filled.length > 1 && (show || asList) && (
        <ChipRow label="Section">
          <Chip href={href({ show: undefined, players: undefined })} active={!show}>
            Everything
          </Chip>
          {filled.map(([s, label]) => (
            <Chip key={s} href={href({ show: s, players: undefined }, s === show ? filter : elsewhere)} active={s === show}>
              {label} {groups[s].length}
            </Chip>
          ))}
        </ChipRow>
      )}

      {show === "board" && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div className="flex items-center gap-4">
            <span className="text-muted">Players</span>
            <ChipRow label="Players">
              {PLAYER_FILTERS.map(([id, label]) => (
                <Chip key={id} href={href({ players: id === "any" ? undefined : id })} active={players[0] === id}>
                  {label}
                </Chip>
              ))}
            </ChipRow>
          </div>
          <Link href="/shelf/game-night" className={BUTTON_QUIET}>
            Game night
          </Link>
        </div>
      )}

      {total === 0 ? (
        <Empty>Nothing here yet. Scan a barcode, or search for a title and choose “Add a copy”.</Empty>
      ) : standing.length === 0 ? (
        <Empty>{filtering ? "Nothing on your shelf matches that." : "No board game on the shelf fits that many players."}</Empty>
      ) : asList ? (
        <AtoZ items={shown.flatMap(rowsOf).map((row) => ({ ...item(row), format: row.formats.join(", ") }))} />
      ) : (
        <Bookcase key={`${show}:${players[0]}`} bays={standing} whole={Boolean(show)} pull={pull} />
      )}

      {lent.length > 0 && (
        <section className="mt-4 max-w-2xl">
          <SectionTitle>Lent out</SectionTitle>
          <ul className="divide-y divide-line">
            {lent.map((l) => (
              <li key={l.href} className="flex items-center gap-3 py-2">
                <Link href={l.href} className="min-w-0 flex-1 py-1">
                  <span className="block font-semibold">{l.name}</span>
                  <span className="block text-sm text-muted">{[`${l.to} has it`, l.at && `since ${dateLabel(l.at)}`, l.what].filter(Boolean).join(" · ")}</span>
                </Link>
                <form action={markReturned}>
                  <input type="hidden" name={l.href.startsWith("/things/") ? "thingId" : "copyId"} value={l.href.split("/").at(-1)} />
                  <Submit aria-label={`${l.name} is back`} className={BUTTON_QUIET}>
                    It&apos;s back
                  </Submit>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="mt-2 flex flex-wrap gap-x-6 text-[15px] font-semibold">
        <Link href="/lego" className="inline-flex min-h-11 items-center underline decoration-line-strong underline-offset-4">
          Lego
        </Link>
        <Link href="/things" className="inline-flex min-h-11 items-center underline decoration-line-strong underline-offset-4">
          Guitars and other things
        </Link>
        {aiConfigured() && (
          <Link href="/shelf/photo" className="inline-flex min-h-11 items-center underline decoration-line-strong underline-offset-4">
            Photograph a shelf
          </Link>
        )}
        <Link href="/discover" className="inline-flex min-h-11 items-center underline decoration-line-strong underline-offset-4">
          Add by searching
        </Link>
        <Link href="/shelf/import" className="inline-flex min-h-11 items-center underline decoration-line-strong underline-offset-4">
          Import games
        </Link>
      </p>
    </div>
  );
}

/** Everything by its first letter, leaving out "The" and "A". */
function AtoZ({ items }: { items: (ShelfItem & { format: string })[] }) {
  const letters = new Map<string, { sort: string; item: (typeof items)[number] }[]>();
  const sorted = items.map((item) => ({ item, sort: item.name.replace(/^(the|an?) (?=\S)/i, "") })).sort((a, b) => byName.compare(a.sort, b.sort));
  for (const row of sorted) {
    const first = row.sort.normalize("NFD")[0].toUpperCase();
    const letter = /[A-Z]/.test(first) ? first : "#";
    letters.set(letter, [...(letters.get(letter) ?? []), row]);
  }
  return (
    <div className="gap-9 md:columns-2 lg:columns-3">
      {[...letters].map(([letter, rows]) => (
        <section key={letter} aria-label={letter === "#" ? "Numbers and signs" : letter} className="flex border-t-2 border-ink">
          <h2 className="w-11 shrink-0 text-3xl leading-[44px] font-black text-accent">{letter}</h2>
          <ul className="min-w-0 flex-1 divide-y divide-line">
            {rows.map(({ item }) => (
              <li key={item.key} className="break-inside-avoid">
                <Link href={item.href} className="flex min-h-11 items-center justify-between gap-3 py-1.5">
                  <span className="min-w-0 text-lg leading-tight font-bold break-words">{item.name}</span>
                  <span className="max-w-[45%] shrink-0 text-right text-[15px] leading-tight text-muted">{item.format}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
