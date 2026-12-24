import type { Metadata } from "next";
import Link from "next/link";
import { PickOne } from "@/components/pick-one";
import { Poster } from "@/components/poster";
import { CARD, Chip, ChipRow, Empty, PageTitle, Tag } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { bggConfigured } from "@/lib/bgg";
import { forTonight, type NightFilter, type Weight } from "@/lib/game-night";
import { dateLabel, playersLabel, playTimeLabel } from "@/lib/labels";
import { getHousehold, ownedBoardGames } from "@/lib/queries";

export const metadata: Metadata = { title: "Game night" };

const PLAYERS = [1, 2, 3, 4, 5, 6, 7, 8];
const TIMES: [number, string][] = [
  [30, "30m or less"],
  [60, "1h or less"],
  [120, "2h or less"],
];
const WEIGHTS: [Weight, string][] = [
  ["light", "Light"],
  ["medium", "Medium"],
  ["heavy", "Heavy"],
];
const FIT_LABELS = { best: "Best with", good: "Good with" };

export default async function GameNight({ searchParams }: PageProps<"/shelf/game-night">) {
  const user = await requireUser();
  const params = await searchParams;
  const [games, household] = await Promise.all([ownedBoardGames(user), getHousehold(user.householdId)]);

  // Until somebody says otherwise, it is the people who live here.
  const asked = Number(params.players);
  const players = params.players === "any" ? undefined : PLAYERS.includes(asked) ? asked : household.members.length;
  const filter: NightFilter = {
    players,
    minutes: TIMES.find(([m]) => String(m) === params.time)?.[0],
    weight: WEIGHTS.find(([w]) => w === params.weight)?.[0],
  };
  const href = (change: Partial<Record<"players" | "time" | "weight", string>>) => {
    const next = { players: players ? String(players) : "any", time: filter.minutes ? String(filter.minutes) : "", weight: filter.weight ?? "", ...change };
    return `/shelf/game-night?${new URLSearchParams(Object.entries(next).filter(([, v]) => v))}`;
  };
  const rows = forTonight(games, filter);
  const unread = games.filter((g) => !g.details?.minPlayers).length;

  return (
    <div className="flex flex-col gap-6">
      <PageTitle sub="From the board games on your shelf, best fit first, then the ones you have left longest.">Game night</PageTitle>

      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-muted">Players</span>
          <ChipRow label="Players">
            {PLAYERS.map((n) => (
              <Chip key={n} href={href({ players: String(n) })} active={players === n}>
                {n}
              </Chip>
            ))}
            <Chip href={href({ players: "any" })} active={!players}>
              Any
            </Chip>
          </ChipRow>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-muted">Time</span>
          <ChipRow label="Time">
            <Chip href={href({ time: "" })} active={!filter.minutes}>
              Any
            </Chip>
            {TIMES.map(([m, label]) => (
              <Chip key={m} href={href({ time: String(m) })} active={filter.minutes === m}>
                {label}
              </Chip>
            ))}
          </ChipRow>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-muted">Difficulty</span>
          <ChipRow label="Difficulty">
            <Chip href={href({ weight: "" })} active={!filter.weight}>
              Any
            </Chip>
            {WEIGHTS.map(([w, label]) => (
              <Chip key={w} href={href({ weight: w })} active={filter.weight === w}>
                {label}
              </Chip>
            ))}
          </ChipRow>
        </div>
      </div>

      {rows.length > 1 && <PickOne key={href({})} games={rows.map(({ id, name }) => ({ id, name }))} />}

      {rows.length === 0 ? (
        <Empty>
          {games.length ? (
            "No board game on the shelf fits all of that."
          ) : (
            <>
              No board games on the shelf yet.{" "}
              <Link href="/shelf/scan" className="text-accent underline">
                Scan one to add it
              </Link>
              {bggConfigured() && (
                <>
                  , or{" "}
                  <Link href="/shelf/import/board-games" className="text-accent underline">
                    bring them in from BoardGameGeek
                  </Link>
                </>
              )}
              .
            </>
          )}
        </Empty>
      ) : (
        <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {rows.map((g) => (
            <li key={g.id}>
              <Link href={`/title/${g.id}`} className={`${CARD} flex items-center gap-4 p-3`}>
                <Poster name={g.name} url={g.posterUrl} sizes="72px" className="w-18" square />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="font-semibold">{g.name}</span>
                  <span className="text-sm text-muted">{[playersLabel(g.details), playTimeLabel(g)].filter(Boolean).join(" · ")}</span>
                  <span className="text-sm text-muted">{g.lastPlayed ? `Last played ${dateLabel(g.lastPlayed.toISOString())}` : "Not played yet"}</span>
                  {g.fit && g.fit !== "fits" && (
                    <span>
                      <Tag tone={g.fit === "best" ? "service" : "owned"}>
                        {FIT_LABELS[g.fit]} {players}
                      </Tag>
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {unread > 0 && (
        <p className="text-sm text-muted">
          {unread} {unread === 1 ? "game has" : "games have"} no player count yet, so {unread === 1 ? "it shows" : "they show"} only under “Any”.
        </p>
      )}
    </div>
  );
}
