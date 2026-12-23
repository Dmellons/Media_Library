// lib/game-night.ts — which board games suit the people at the table, and who
// has won what. Pure functions, safe to import anywhere.
import type { PlayParticipant, TitleDetails } from "@/db/schema";

export type Fit = "best" | "good" | "fits";

/** How well a game suits this many players, or null when it cannot be played with that many. */
export function fitFor(details: TitleDetails | null, players: number): Fit | null {
    const min = details?.minPlayers;
    if (!min) return null;
    if (players < min || players > (details.maxPlayers ?? min)) return null;
    if (details.bestWith?.includes(players)) return "best";
    return details.goodWith?.includes(players) ? "good" : "fits";
}

export type Weight = "light" | "medium" | "heavy";

/** BoardGameGeek's 1 to 5 in a word. */
export const weightOf = (complexity: number | undefined): Weight | null => (!complexity ? null : complexity < 2 ? "light" : complexity <= 3 ? "medium" : "heavy");

export type NightGame = { name: string; details: TitleDetails | null; runtimeMinutes: number | null; lastPlayed: Date | null };
export type NightFilter = { players?: number; minutes?: number; weight?: Weight };

const FIT_ORDER: Record<Fit, number> = { best: 0, good: 1, fits: 2 };

/**
 * The games that suit, best fit first, then the ones longest unplayed. A game
 * whose length or weight is unknown is left out once that is asked for.
 */
export function forTonight<T extends NightGame>(games: T[], { players, minutes, weight }: NightFilter): (T & { fit: Fit | null })[] {
    return games
        .filter((g) => !g.details?.isExpansion)
        .map((g) => ({ ...g, fit: players ? fitFor(g.details, players) : null }))
        .filter((g) => (!players || g.fit) && (!minutes || (g.runtimeMinutes && g.runtimeMinutes <= minutes)) && (!weight || weightOf(g.details?.complexity) === weight))
        .sort(
            (a, b) =>
                (a.fit ? FIT_ORDER[a.fit] : 0) - (b.fit ? FIT_ORDER[b.fit] : 0) ||
                (a.lastPlayed?.getTime() ?? 0) - (b.lastPlayed?.getTime() ?? 0) ||
                a.name.localeCompare(b.name),
        );
}

/** "2, 3 and 4" reads better than "2, 3, 4". */
export const andList = (parts: (string | number)[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

/**
 * The players sent by the "Log a play" form, checked: only members of the
 * household by id, guests by a trimmed name, nobody twice.
 */
export function readPlayers(raw: string, memberIds: string[]): PlayParticipant[] {
    let list: unknown;
    try {
        list = JSON.parse(raw);
    } catch {
        return [];
    }
    if (!Array.isArray(list)) return [];
    const seen = new Set<string>();
    const out: PlayParticipant[] = [];
    for (const p of list.slice(0, 30)) {
        if (typeof p !== "object" || p === null) continue;
        const guestName = typeof p.guestName === "string" ? p.guestName.trim().replace(/\s+/g, " ").slice(0, 60) : "";
        const userId = memberIds.find((id) => id === p.userId);
        const key = userId ?? (guestName && `guest:${guestName.toLowerCase()}`);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push({ ...(userId ? { userId } : { guestName }), ...(p.won === true && { won: true }) });
    }
    return out;
}

/** Everyone who has won, most wins first. */
export function winners(plays: { players: PlayParticipant[] }[], nameOf: (p: PlayParticipant) => string): { name: string; wins: number }[] {
    const wins = new Map<string, number>();
    for (const play of plays) for (const p of play.players) if (p.won) wins.set(nameOf(p), (wins.get(nameOf(p)) ?? 0) + 1);
    return [...wins].map(([name, n]) => ({ name, wins: n })).sort((a, b) => b.wins - a.wins || a.name.localeCompare(b.name));
}
