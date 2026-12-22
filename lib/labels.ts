// lib/labels.ts — the words the interface uses for stored values. Safe to import anywhere.

export type Kind = "movie" | "tv" | "video_game" | "board_game";
export type Status = "queued" | "in_progress" | "paused" | "finished" | "dropped";
/** A library scope: a status, or "none" for owned-with-no-plans. */
export type Scope = Status | "none";

export const KIND_LABELS: Record<Kind, string> = {
    movie: "Movie",
    tv: "Show",
    video_game: "Video game",
    board_game: "Board game",
};

export const STATUS_LABELS: Record<Scope, string> = {
    queued: "Queued",
    in_progress: "In progress",
    paused: "Paused",
    finished: "Finished",
    dropped: "Dropped",
    none: "In library",
};

export const STATUSES: Status[] = ["queued", "in_progress", "paused", "finished", "dropped"];
export const SCOPES: Scope[] = ["queued", "in_progress", "paused", "finished", "dropped", "none"];

export const FORMAT_LABELS: Record<string, string> = {
    bluray_4k: "4K Blu-ray",
    bluray: "Blu-ray",
    dvd: "DVD",
    game_disc: "Game disc",
    game_cartridge: "Cartridge",
    board_game: "Board game",
    steam: "Steam",
    xbox: "Xbox",
    playstation: "PlayStation",
    switch: "Switch",
    epic: "Epic",
    gog: "GOG",
    digital_other: "Digital",
};

/** The formats offered when adding a copy of each kind of title. */
export const FORMATS_BY_KIND: Record<Kind, string[]> = {
    movie: ["bluray_4k", "bluray", "dvd", "digital_other"],
    tv: ["bluray_4k", "bluray", "dvd", "digital_other"],
    video_game: ["steam", "xbox", "playstation", "switch", "epic", "gog", "game_disc", "game_cartridge", "digital_other"],
    board_game: ["board_game"],
};

export const PHYSICAL_FORMATS = new Set(["bluray_4k", "bluray", "dvd", "game_disc", "game_cartridge", "board_game"]);

export function runtimeLabel(minutes: number | null | undefined): string | null {
    if (!minutes || minutes <= 0) return null;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

type MetaTitle = {
    kind: Kind;
    year?: number | null;
    runtimeMinutes?: number | null;
    details?: { seasons?: number; minPlayers?: number; maxPlayers?: number } | null;
};

/** The grey line under a title: "Movie · 2024 · 2h 46m". */
export function metaLine(t: MetaTitle): string {
    const parts: string[] = [KIND_LABELS[t.kind]];
    if (t.year) parts.push(String(t.year));
    if (t.kind === "tv" && t.details?.seasons) parts.push(`${t.details.seasons} season${t.details.seasons === 1 ? "" : "s"}`);
    if (t.kind === "board_game" && t.details?.minPlayers) {
        const { minPlayers: min, maxPlayers: max } = t.details;
        parts.push(`${max && max !== min ? `${min}–${max}` : min} players`);
    }
    if (t.kind !== "video_game") {
        const runtime = runtimeLabel(t.runtimeMinutes);
        if (runtime) parts.push(runtime);
    }
    return parts.join(" · ");
}

/** A Google search for an actor. The word "actor" sets them apart from others of the same name. */
export const actorSearchUrl = (name: string) => `https://www.google.com/search?${new URLSearchParams({ q: `${name} actor` })}`;

/** "Mar 1, 2024", from an ISO date. The date is a calendar day, so no time zone may shift it. */
export function dateLabel(date: string | null | undefined): string | null {
    if (!date) return null;
    return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${date.slice(0, 10)}T00:00:00Z`));
}

/** True for a day that has arrived, by the server's clock. No date means nobody has said, so no. */
export const hasAired = (date: string | null | undefined) => Boolean(date) && date! <= new Date().toLocaleDateString("en-CA");
