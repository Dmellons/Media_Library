// lib/labels.ts — the words the interface uses for stored values. Safe to import anywhere.

export type Kind = "movie" | "tv" | "video_game" | "board_game" | "book" | "comic";
/** The service a title's data comes from. */
export type Source = "tmdb" | "igdb" | "bgg" | "openlibrary" | "metron";
export type Status = "queued" | "in_progress" | "paused" | "finished" | "dropped";
/** A library scope: a status, or "none" for owned-with-no-plans. */
export type Scope = Status | "none";

export const KIND_LABELS: Record<Kind, string> = {
    movie: "Movie",
    tv: "Show",
    video_game: "Video game",
    board_game: "Board game",
    book: "Book",
    comic: "Comic",
};

export const KINDS = Object.keys(KIND_LABELS) as Kind[];

/** Kinds a subscription can include, so a page says where they are streaming or included. */
export const onServices = (kind: Kind) => kind === "movie" || kind === "tv" || kind === "video_game";
export const isReading = (kind: Kind | null) => kind === "book" || kind === "comic";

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
    hardcover: "Hardcover",
    paperback: "Paperback",
    ebook: "E-book",
    audiobook: "Audiobook",
    comic_issue: "Single issue",
    graphic_novel: "Graphic novel",
};

/** The formats offered when adding a copy of each kind of title. */
export const FORMATS_BY_KIND: Record<Kind, string[]> = {
    movie: ["bluray_4k", "bluray", "dvd", "digital_other"],
    tv: ["bluray_4k", "bluray", "dvd", "digital_other"],
    video_game: ["steam", "xbox", "playstation", "switch", "epic", "gog", "digital_other", "game_disc", "game_cartridge"],
    board_game: ["board_game"],
    book: ["hardcover", "paperback", "ebook", "audiobook"],
    comic: ["comic_issue", "graphic_novel", "ebook"],
};

/** The consoles offered for a game on a disc or cartridge. Older ones go in as "Game disc" or "Cartridge" with a note. */
export const PLATFORMS_BY_FORMAT: Record<string, string[]> = {
    game_disc: ["PS5", "PS4", "Xbox Series X", "Xbox One"],
    game_cartridge: ["Switch 2", "Switch"],
};

/** The platform if it is one this format comes on, otherwise null. */
export const platformFor = (format: string, platform: string | null | undefined): string | null =>
    platform && PLATFORMS_BY_FORMAT[format]?.includes(platform) ? platform : null;

/** The choices when adding a copy by hand. A disc or cartridge has one per console: "game_disc:PS5". */
export function copyChoices(kind: Kind): { value: string; label: string }[] {
    return FORMATS_BY_KIND[kind].flatMap((format) => [
        ...(PLATFORMS_BY_FORMAT[format] ?? []).map((platform) => ({ value: `${format}:${platform}`, label: copyLabel({ format, platform }) })),
        { value: format, label: PLATFORMS_BY_FORMAT[format] ? `Other ${format === "game_cartridge" ? "cartridge" : "disc"}` : FORMAT_LABELS[format] },
    ]);
}

/** Where a photo of one of the household's copies is shown from. */
export const photoUrl = (id: string) => `/api/photos/${id}`;

/** What a copy is called: "Steam", "4K Blu-ray", "PS5 disc", "Switch cartridge". */
export function copyLabel(copy: { format: string; platform?: string | null }): string {
    if (copy.platform) return `${copy.platform} ${copy.format === "game_cartridge" ? "cartridge" : "disc"}`;
    return FORMAT_LABELS[copy.format] ?? copy.format;
}

export const PHYSICAL_FORMATS = new Set(["bluray_4k", "bluray", "dvd", "game_disc", "game_cartridge", "board_game", "hardcover", "paperback", "comic_issue", "graphic_novel"]);

export function runtimeLabel(minutes: number | null | undefined): string | null {
    if (!minutes || minutes <= 0) return null;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

/** "2–4 players", "1 player". */
export function playersLabel(d: { minPlayers?: number; maxPlayers?: number } | null | undefined): string | null {
    if (!d?.minPlayers) return null;
    const { minPlayers: min, maxPlayers: max } = d;
    return max && max > min ? `${min}–${max} players` : `${min} ${min === 1 ? "player" : "players"}`;
}

/** "45m–1h 30m", or the one length when the box gives only one. */
export function playTimeLabel(t: { runtimeMinutes?: number | null; details?: { minMinutes?: number } | null }): string | null {
    return [runtimeLabel(t.details?.minMinutes), runtimeLabel(t.runtimeMinutes)].filter(Boolean).join("–") || null;
}

type MetaTitle = {
    kind: Kind;
    year?: number | null;
    runtimeMinutes?: number | null;
    details?: { seasons?: number; minPlayers?: number; maxPlayers?: number; isExpansion?: boolean; authors?: string[] } | null;
};

/** The grey line under a title: "Movie · 2024 · 2h 46m", "Book · Frank Herbert · 1965". */
export function metaLine(t: MetaTitle): string {
    const parts: string[] = [t.details?.isExpansion ? "Expansion" : KIND_LABELS[t.kind]];
    if (isReading(t.kind) && t.details?.authors?.length) parts.push(t.details.authors[0]);
    if (t.year) parts.push(String(t.year));
    if (t.kind === "tv" && t.details?.seasons) parts.push(`${t.details.seasons} season${t.details.seasons === 1 ? "" : "s"}`);
    const players = t.kind === "board_game" && playersLabel(t.details);
    if (players) parts.push(players);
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

/** Today by the server's clock, as an ISO date. */
export const today = () => new Date().toLocaleDateString("en-CA");

/** True for a day that has arrived, by the server's clock. No date means nobody has said, so no. */
export const hasAired = (date: string | null | undefined) => Boolean(date) && date! <= today();

/** How long ago something happened: "3 hours ago", "yesterday". */
export function agoLabel(at: Date, now = new Date()): string {
    const seconds = Math.max(0, (now.getTime() - at.getTime()) / 1000);
    if (seconds < 60) return "just now";
    const [size, unit] = seconds < 3600 ? ([60, "minute"] as const) : seconds < 86_400 ? ([3600, "hour"] as const) : ([86_400, "day"] as const);
    return new Intl.RelativeTimeFormat("en-US", { numeric: "auto" }).format(-Math.floor(seconds / size), unit);
}
