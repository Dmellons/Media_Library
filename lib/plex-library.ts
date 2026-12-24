// lib/plex-library.ts — makes sense of what a Plex server says is in it.
//
// Plex files each film and show under an id from TMDB, IMDb or TheTVDB. New
// libraries list all of them in `Guid`; ones still on Plex's old agents have a
// single address in `guid` instead.

export type PlexKind = "movie" | "tv";

export type RawPlexItem = {
    /** The server's own number for it. */
    ratingKey?: string;
    title?: string;
    year?: number;
    /** Seconds since 1970. */
    addedAt?: number;
    guid?: string;
    Guid?: { id?: string }[];
};

export type PlexIds = { tmdb?: string; imdb?: string; tvdb?: string };
export type PlexItem = { key: string | null; kind: PlexKind; name: string; year: number | null; addedAt: Date | null; ids: PlexIds };

const PATTERNS: [keyof PlexIds, RegExp][] = [
    ["tmdb", /^(?:tmdb|com\.plexapp\.agents\.themoviedb):\/\/(\d{1,12})(?![^?/])/],
    ["imdb", /^(?:imdb|com\.plexapp\.agents\.imdb):\/\/(tt\d{5,12})(?![^?/])/],
    ["tvdb", /^(?:tvdb|com\.plexapp\.agents\.thetvdb):\/\/(\d{1,12})(?![^?/])/],
];

export function plexIds(raw: Pick<RawPlexItem, "guid" | "Guid">): PlexIds {
    const ids: PlexIds = {};
    for (const address of [...(raw.Guid ?? []).map((g) => g.id), raw.guid]) {
        for (const [source, pattern] of PATTERNS) {
            const id = address?.match(pattern)?.[1];
            if (id) ids[source] ??= id;
        }
    }
    return ids;
}

export function plexItemFrom(kind: PlexKind, raw: RawPlexItem): PlexItem {
    return {
        key: raw.ratingKey ?? null,
        kind,
        name: raw.title?.trim() || "Untitled",
        year: raw.year || null,
        addedAt: raw.addedAt ? new Date(raw.addedAt * 1000) : null,
        ids: plexIds(raw),
    };
}

/** A library of home videos has no films in it to look up, though Plex files it as "movie". */
export function sectionKind(section: { type?: string; agent?: string }): PlexKind | null {
    if (section.agent?.endsWith(".none")) return null;
    if (section.type === "movie") return "movie";
    if (section.type === "show") return "tv";
    return null;
}

export type MatchedTitle = { key?: string | null; kind: PlexKind; sourceId: string; name: string; year: number | null; addedAt: Date | null };

/** One row per title: the same film can be in a 4K library as well, and counts from when it first arrived. */
export function uniqueTitles(matched: MatchedTitle[]): MatchedTitle[] {
    const out = new Map<string, MatchedTitle>();
    for (const title of matched) {
        const key = `${title.kind}:${title.sourceId}`;
        const seen = out.get(key);
        if (!seen) out.set(key, { ...title });
        else if (title.addedAt && (!seen.addedAt || title.addedAt < seen.addedAt)) seen.addedAt = title.addedAt;
    }
    return [...out.values()];
}
