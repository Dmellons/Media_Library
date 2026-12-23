import type { Metadata } from "next";
import Link from "next/link";
import { Poster } from "@/components/poster";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, Chip, ChipRow, Empty, PageTitle, Tag } from "@/components/ui";
import { aiConfigured } from "@/lib/ai";
import { requireUser } from "@/lib/auth";
import { STATUS_LABELS, copyLabel, isReading, metaLine, photoUrl, playersLabel, playTimeLabel } from "@/lib/labels";
import { firstName, getHousehold, shelf, type ShelfCopy } from "@/lib/queries";

export const metadata: Metadata = { title: "Shelf" };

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
  for (const c of copies) {
    const key = c.titleId ?? c.copyId;
    const group = groups.get(key) ?? { first: c, formats: [] };
    const label = copyLabel(c);
    if (!group.formats.includes(label)) group.formats.push(label);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export default async function Shelf({ searchParams }: PageProps<"/shelf">) {
  const user = await requireUser();
  const params = await searchParams;
  const [{ copies, services, plays }, household] = await Promise.all([shelf(user), getHousehold(user.householdId)]);

  const groups: Record<Section, ReturnType<typeof byTitle>> = {
    discs: byTitle(copies.filter((c) => ["bluray_4k", "bluray", "dvd"].includes(c.format) || (c.kind !== "video_game" && !isReading(c.kind) && c.format === "digital_other"))),
    games: byTitle(copies.filter((c) => c.kind === "video_game" || ["game_disc", "game_cartridge", "steam", "xbox", "playstation", "switch", "epic", "gog"].includes(c.format))),
    board: byTitle(copies.filter((c) => c.format === "board_game")),
    reading: byTitle(copies.filter(isBookCopy)).sort((a, b) => byName.compare(a.first.name ?? a.first.label ?? "", b.first.name ?? b.first.label ?? "")),
  };
  const sections: [Section, string][] = [
    ["discs", "Movies and shows"],
    ["games", "Video games"],
    ["board", "Board games"],
    ["reading", "Books and comics"],
  ];
  const asked = sections.find(([s]) => s === params.show)?.[0];
  const show: Section = asked ?? sections.find(([s]) => groups[s].length > 0)?.[0] ?? "discs";
  const players = PLAYER_FILTERS.find(([id]) => id === params.players) ?? PLAYER_FILTERS[0];

  let rows = groups[show];
  if (show === "board") {
    // An expansion is not something to play by itself.
    if (players[0] !== "any") rows = rows.filter(({ first }) => !first.details?.isExpansion);
    rows = rows.filter(({ first }) => players[2](first.details?.minPlayers ?? 1, first.details?.maxPlayers ?? first.details?.minPlayers ?? 99));
  }

  const others = household.members.filter((m) => m.id !== user.id).map((m) => firstName(m.name));
  const stats = [
    { n: groups.discs.length, label: "Movies and shows" },
    { n: groups.games.length, label: "Video games" },
    { n: groups.board.length, label: "Board games" },
    { n: groups.reading.length, label: "Books and comics" },
    { n: services, label: "Subscriptions", href: "/settings" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <PageTitle sub={`What the household owns.${others.length ? ` Shared with ${others.join(" and ")}.` : ""}`}>Shelf</PageTitle>
        <div className="flex flex-wrap gap-2">
          <Link href="/shelf/scan" className={`${BUTTON_PRIMARY} flex-1 md:flex-none`}>
            {aiConfigured() ? "Scan barcode or cover" : "Scan a barcode"}
          </Link>
          <Link href="/discover" className={`${BUTTON_QUIET} flex-1 md:flex-none`}>
            Search instead
          </Link>
          <Link href="/shelf/import" className={`${BUTTON_QUIET} w-full md:w-auto`}>
            Import games
          </Link>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {stats.map((s) => {
          const body = (
            <>
              <dd className="font-display text-[28px] leading-tight font-bold">{s.n}</dd>
              <dt className="text-[13px] text-muted">{s.label}</dt>
            </>
          );
          return s.href ? (
            <Link key={s.label} href={s.href} className={`${CARD} flex flex-col-reverse p-4`}>
              {body}
            </Link>
          ) : (
            <div key={s.label} className={`${CARD} flex flex-col-reverse p-4`}>
              {body}
            </div>
          );
        })}
      </dl>

      <ChipRow label="Section">
        {sections.map(([s, label]) => (
          <Chip key={s} href={`/shelf?show=${s}`} active={s === show}>
            {label} · {groups[s].length}
          </Chip>
        ))}
      </ChipRow>

      {show === "board" && groups.board.length > 0 && (
        <Link href="/shelf/game-night" className={`${CARD} flex min-h-14 items-center justify-between gap-3 px-4 py-3`}>
          <span>
            <span className="block font-semibold">Game night</span>
            <span className="block text-[13px] text-muted">Find what suits who is here and how long you have</span>
          </span>
          <span aria-hidden="true" className="text-xl text-muted">
            ›
          </span>
        </Link>
      )}

      {show === "board" && groups.board.length > 0 && (
        <div className="flex items-center gap-3">
          <span className="text-[13px] text-muted">Players</span>
          <ChipRow label="Players">
            {PLAYER_FILTERS.map(([id, label]) => (
              <Chip key={id} href={`/shelf?show=board${id === "any" ? "" : `&players=${id}`}`} active={players[0] === id}>
                {label}
              </Chip>
            ))}
          </ChipRow>
        </div>
      )}

      {rows.length === 0 ? (
        <Empty>
          {show === "board"
            ? groups.board.length
              ? "No board game on the shelf fits that many players."
              : "No board games yet. Scan one to add it."
            : "Nothing here yet. Scan a barcode, or search for a title and choose “Add a copy”."}
        </Empty>
      ) : (
        <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
          {rows.map(({ first: c, formats }) => {
            const name = c.name ?? c.label ?? "Unidentified";
            const played = c.titleId ? plays.get(c.titleId) : undefined;
            const note = !c.titleId
              ? "Not matched yet. Tap to find it"
              : show === "board"
                ? [
                    playersLabel(c.details),
                    playTimeLabel(c),
                    c.details?.isExpansion ? null : played ? `Played ${played.count} ${played.count === 1 ? "time" : "times"}` : "Not played yet",
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : show === "reading"
                  ? [c.details?.authors?.[0], c.year, c.myStatus && STATUS_LABELS[c.myStatus]].filter(Boolean).join(" · ")
                  : c.myStatus
                  ? STATUS_LABELS[c.myStatus]
                  : metaLine({ kind: c.kind!, year: c.year, runtimeMinutes: c.runtimeMinutes, details: c.details });
            const body = (
              <>
                <Poster name={name} url={c.posterUrl ?? (c.photoIds[0] ? photoUrl(c.photoIds[0]) : null)} sizes="36px" className="w-9" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{name}</div>
                  <div className="truncate text-[13px] text-muted">{[c.edition, note].filter(Boolean).join(" · ")}</div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {/* In the board game section every tag would say the same. */}
                  {show === "board"
                    ? c.details?.isExpansion && <Tag>Expansion</Tag>
                    : formats.slice(0, 2).map((f) => <Tag key={f}>{f}</Tag>)}
                </div>
              </>
            );
            const className = `${CARD} flex min-h-[68px] items-center gap-3 px-3 py-2.5`;
            return (
              <li key={c.titleId ?? c.copyId}>
                <Link href={c.titleId ? `/title/${c.titleId}` : `/shelf/match/${c.copyId}`} className={className}>
                  {body}
                </Link>
              </li>
            );
          })}
        </ul>
      )}

    </div>
  );
}
