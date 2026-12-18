// migration/transform.ts
//
// Turns an export of the old Watchlist (see scripts/export-appwrite.ts) into
// rows for the new model. Pure: no database, no network, so the dry run and the
// tests exercise exactly what the real load will write.
//
// Rows refer to each other by natural keys (a user's old id, a title's
// source key); the loader swaps those for database ids.

// ---------------------------------------------------------------------------
// Input: the old shapes
// ---------------------------------------------------------------------------

export type OldUser = {
    $id: string;
    $createdAt?: string;
    email: string;
    name: string;
    labels?: string[];
    prefs?: { profileImage?: string; providers?: unknown; steamId?: string };
    accessedAt?: string;
};

export type OldWatchlistDoc = {
    $id: string;
    $createdAt: string;
    $updatedAt: string;
    $permissions?: string[];
    title: string;
    content_type?: string | null;
    tmdb_type?: string | null;
    tmdb_id?: number | null;
    igdb_id?: number | null;
    release_date?: string | null;
    poster_url?: string | null;
    backdrop_url?: string | null;
    description?: string | null;
    genre_ids?: number[] | null;
    watch_status?: string | null;
    play_status?: string | null;
    date_watched?: string | null;
    rating?: number | null;
    user_review?: string | null;
    is_favorite?: boolean | null;
    plex_request?: boolean | null;
    platforms_owned?: string[] | null;
};

export type OldRating = {
    user_id: string;
    tmdb_id: number;
    tmdb_type: string;
    rating: number;
    review?: string | null;
    tags?: string[] | null;
    notes?: string | null;
    date_watched?: string | null;
    rewatch_count?: number | null;
    is_favorite?: boolean | null;
    is_public?: boolean | null;
};

export type MigrationConfig = {
    /** Accounts that share a household. Everyone else gets one of their own. */
    households: { name: string; emails: string[] }[];
    adminEmails: string[];
};

// ---------------------------------------------------------------------------
// Output: the new rows
// ---------------------------------------------------------------------------

export type Status = "queued" | "in_progress" | "paused" | "finished" | "dropped";
export type TitleKind = "movie" | "tv" | "video_game" | "board_game";

export type NewHousehold = { key: string; name: string; hasPlex: boolean };
export type NewUser = {
    legacyId: string;
    householdKey: string;
    email: string;
    name: string;
    avatarUrl: string | null;
    role: "admin" | "member";
    canRequestPlex: boolean;
    steamId: string | null;
    createdAt: string | null;
};
export type NewTitle = {
    key: string;
    kind: TitleKind;
    source: "tmdb" | "igdb";
    sourceId: string;
    name: string;
    year: number | null;
    releaseDate: string | null;
    overview: string | null;
    posterUrl: string | null;
    backdropUrl: string | null;
    genres: string[];
};
export type NewEntry = {
    userLegacyId: string;
    titleKey: string;
    status: Status | null;
    rating: number | null;
    ratingVisibility: "private" | "friends";
    review: string | null;
    notes: string | null;
    tags: string[];
    isFavorite: boolean;
    finishedAt: string | null;
    timesFinished: number;
    addedAt: string;
    updatedAt: string;
};
export type NewCopy = {
    householdKey: string;
    titleKey: string;
    medium: "digital";
    format: string;
    addedByLegacyId: string;
    addedAt: string;
};
export type NewRequest = { userLegacyId: string; titleKey: string; createdAt: string };
/** A TMDB provider id the household subscribes to. */
export type NewService = { householdKey: string; tmdbProviderId: number };

export type Report = {
    oldItems: number;
    skipped: { id: string; title: string; reason: string }[];
    duplicatesMerged: number;
    steamGamesLeftWithoutStatus: number;
    statusDefaultedToQueued: number;
    ratingsFolded: number;
    ratingsWithoutEntry: number;
    perUser: { legacyId: string; oldItems: number; entries: number; merged: number }[];
};

export type Result = {
    households: NewHousehold[];
    users: NewUser[];
    titles: NewTitle[];
    entries: NewEntry[];
    copies: NewCopy[];
    requests: NewRequest[];
    services: NewService[];
    report: Report;
};

// ---------------------------------------------------------------------------
// Mapping rules
// ---------------------------------------------------------------------------

const TMDB_GENRES: Record<number, string> = {
    28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime",
    99: "Documentary", 18: "Drama", 10751: "Family", 14: "Fantasy", 36: "History",
    27: "Horror", 10402: "Music", 9648: "Mystery", 10749: "Romance",
    878: "Science Fiction", 10770: "TV Movie", 53: "Thriller", 10752: "War",
    37: "Western", 10759: "Action & Adventure", 10762: "Kids", 10763: "News",
    10764: "Reality", 10765: "Sci-Fi & Fantasy", 10766: "Soap", 10767: "Talk",
    10768: "War & Politics",
};

const WATCH_STATUS: Record<string, Status> = {
    want_to_watch: "queued",
    watching: "in_progress",
    on_hold: "paused",
    completed: "finished",
    dropped: "dropped",
};

const PLAY_STATUS: Record<string, Status> = {
    backlog: "queued",
    playing: "in_progress",
    endless: "in_progress",
    completed: "finished",
    platinum: "finished",
    dropped: "dropped",
};

const DIGITAL_FORMATS = new Set(["steam", "xbox", "playstation", "switch", "epic", "gog"]);

/** When the same person has a title twice, the copy furthest along wins. */
const STATUS_RANK: Record<string, number> = { finished: 5, in_progress: 4, paused: 3, dropped: 2, queued: 1 };
const rank = (s: Status | null) => (s ? STATUS_RANK[s] : 0);

/** The old app recorded ownership only in per-document permissions. */
export function ownerOf(doc: { $permissions?: string[] }): string | null {
    const perms = doc.$permissions ?? [];
    const perm = perms.find((p) => p.startsWith('update("user:')) ?? perms.find((p) => p.includes("user:"));
    return perm?.match(/user:([^"]+)/)?.[1] ?? null;
}

export function titleOf(doc: OldWatchlistDoc): Omit<NewTitle, "name" | "overview" | "posterUrl" | "backdropUrl" | "genres" | "year" | "releaseDate"> | null {
    const type = doc.content_type ?? doc.tmdb_type ?? "";
    if (doc.igdb_id) {
        return { key: `igdb:video_game:${doc.igdb_id}`, kind: "video_game", source: "igdb", sourceId: String(doc.igdb_id) };
    }
    if (!doc.tmdb_id) return null;
    if (type === "movie" || type === "short_film") {
        return { key: `tmdb:movie:${doc.tmdb_id}`, kind: "movie", source: "tmdb", sourceId: String(doc.tmdb_id) };
    }
    if (type.startsWith("tv")) {
        return { key: `tmdb:tv:${doc.tmdb_id}`, kind: "tv", source: "tmdb", sourceId: String(doc.tmdb_id) };
    }
    return null;
}

/**
 * The Steam import marked every game with playtime as "playing". Those become
 * "in library, no status" unless the item was edited after it was imported.
 */
function isUntouchedSteamImport(doc: OldWatchlistDoc): boolean {
    const edited = Math.abs(Date.parse(doc.$updatedAt) - Date.parse(doc.$createdAt)) > 60_000;
    return (
        Boolean(doc.platforms_owned?.includes("steam")) &&
        doc.play_status === "playing" &&
        !edited &&
        doc.rating == null &&
        !doc.user_review &&
        !doc.is_favorite
    );
}

function statusOf(doc: OldWatchlistDoc, kind: TitleKind): { status: Status | null; rule: "steam" | "defaulted" | "mapped" } {
    if (kind === "video_game") {
        if (isUntouchedSteamImport(doc)) return { status: null, rule: "steam" };
        const fromPlay = doc.play_status ? PLAY_STATUS[doc.play_status] : undefined;
        if (fromPlay) return { status: fromPlay, rule: "mapped" };
    }
    const fromWatch = doc.watch_status ? WATCH_STATUS[doc.watch_status] : undefined;
    if (fromWatch) return { status: fromWatch, rule: "mapped" };
    // No status at all is shown as "want to watch" in the old app.
    return { status: "queued", rule: "defaulted" };
}

const isoDate = (value: string | null | undefined): string | null =>
    value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;

const clean = (text: string | null | undefined): string | null => {
    const trimmed = text?.trim();
    return trimmed && trimmed !== "No description available" ? trimmed : null;
};

/** Older accounts stored a CSV string, newer ones an array, and 0 means "none". */
export function providerIds(raw: unknown): number[] {
    const values: unknown[] = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [];
    return [...new Set(values.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}

// ---------------------------------------------------------------------------
// The transform
// ---------------------------------------------------------------------------

export function transform(
    input: { users: OldUser[]; watchlist: OldWatchlistDoc[]; ratings: OldRating[] },
    config: MigrationConfig,
): Result {
    const report: Report = {
        oldItems: input.watchlist.length,
        skipped: [],
        duplicatesMerged: 0,
        steamGamesLeftWithoutStatus: 0,
        statusDefaultedToQueued: 0,
        ratingsFolded: 0,
        ratingsWithoutEntry: 0,
        perUser: [],
    };

    // --- Households and users ------------------------------------------------
    const admins = new Set(config.adminEmails.map((e) => e.toLowerCase()));
    const sharedByEmail = new Map<string, string>();
    for (const h of config.households) for (const e of h.emails) sharedByEmail.set(e.toLowerCase(), h.name);

    const households = new Map<string, NewHousehold>();
    const users: NewUser[] = [];
    const userById = new Map<string, NewUser>();
    const services = new Map<string, NewService>();

    for (const old of input.users) {
        const email = old.email.toLowerCase();
        const shared = sharedByEmail.get(email);
        const householdKey = shared ? `shared:${shared}` : `user:${old.$id}`;
        const hasPlex = Boolean(old.labels?.includes("plex"));

        const household = households.get(householdKey) ?? {
            key: householdKey,
            name: shared ?? `${old.name || email.split("@")[0]}'s household`,
            hasPlex: false,
        };
        household.hasPlex ||= hasPlex;
        households.set(householdKey, household);

        const user: NewUser = {
            legacyId: old.$id,
            householdKey,
            email,
            name: old.name || email.split("@")[0],
            avatarUrl: old.prefs?.profileImage || null,
            role: admins.has(email) ? "admin" : "member",
            canRequestPlex: hasPlex,
            steamId: old.prefs?.steamId || null,
            createdAt: old.$createdAt ?? null,
        };
        users.push(user);
        userById.set(old.$id, user);

        // Subscriptions become the household's: the union of its members'.
        for (const id of providerIds(old.prefs?.providers)) {
            services.set(`${householdKey}:${id}`, { householdKey, tmdbProviderId: id });
        }
    }

    // --- Titles, entries, copies, requests -------------------------------------
    const titles = new Map<string, NewTitle>();
    const entries = new Map<string, NewEntry>();
    const copies = new Map<string, NewCopy>();
    const requests = new Map<string, NewRequest>();
    const perUser = new Map<string, { oldItems: number; merged: number }>();

    // Oldest first, so "added" dates and first-seen title data are stable.
    const docs = [...input.watchlist].sort((a, b) => a.$createdAt.localeCompare(b.$createdAt));

    for (const doc of docs) {
        const skip = (reason: string) => report.skipped.push({ id: doc.$id, title: doc.title, reason });

        const ownerId = ownerOf(doc);
        const owner = ownerId ? userById.get(ownerId) : undefined;
        if (!owner) { skip(ownerId ? "owner account no longer exists" : "no owner in permissions"); continue; }

        const ref = titleOf(doc);
        if (!ref) { skip("no TMDB or IGDB id"); continue; }

        const stats = perUser.get(owner.legacyId) ?? { oldItems: 0, merged: 0 };
        stats.oldItems++;
        perUser.set(owner.legacyId, stats);

        // Title: the first copy seen creates it; later copies fill any gaps.
        const releaseDate = isoDate(doc.release_date);
        const candidate: NewTitle = {
            ...ref,
            name: doc.title,
            year: releaseDate ? Number(releaseDate.slice(0, 4)) : null,
            releaseDate,
            overview: clean(doc.description),
            posterUrl: doc.poster_url || null,
            backdropUrl: doc.backdrop_url || null,
            // IGDB genre ids are a different numbering; games get genres on refresh.
            genres: ref.source === "tmdb"
                ? (doc.genre_ids ?? []).map((id) => TMDB_GENRES[id]).filter(Boolean)
                : [],
        };
        const title = titles.get(ref.key);
        if (!title) {
            titles.set(ref.key, candidate);
        } else {
            title.overview ??= candidate.overview;
            title.posterUrl ??= candidate.posterUrl;
            title.backdropUrl ??= candidate.backdropUrl;
            title.releaseDate ??= candidate.releaseDate;
            title.year ??= candidate.year;
            if (title.genres.length === 0) title.genres = candidate.genres;
        }

        // Entry
        const { status, rule } = statusOf(doc, ref.kind);
        const next: NewEntry = {
            userLegacyId: owner.legacyId,
            titleKey: ref.key,
            status,
            rating: doc.rating != null && doc.rating >= 1 && doc.rating <= 10 ? doc.rating : null,
            ratingVisibility: "private",
            review: clean(doc.user_review),
            notes: null,
            tags: doc.play_status === "platinum" ? ["platinum"] : [],
            isFavorite: Boolean(doc.is_favorite),
            finishedAt: doc.date_watched ?? null,
            timesFinished: status === "finished" ? 1 : 0,
            addedAt: doc.$createdAt,
            updatedAt: doc.$updatedAt,
        };

        const entryKey = `${owner.legacyId}|${ref.key}`;
        const existing = entries.get(entryKey);
        if (!existing) {
            entries.set(entryKey, next);
            if (rule === "steam") report.steamGamesLeftWithoutStatus++;
            if (rule === "defaulted") report.statusDefaultedToQueued++;
        } else {
            // Merge a duplicate: most advanced status, any rating or review,
            // the earliest added date.
            report.duplicatesMerged++;
            stats.merged++;
            const newer = next.updatedAt > existing.updatedAt ? next : existing;
            const older = newer === next ? existing : next;
            existing.status = rank(next.status) > rank(existing.status) ? next.status : existing.status;
            existing.rating = newer.rating ?? older.rating;
            existing.review = newer.review ?? older.review;
            existing.isFavorite ||= next.isFavorite;
            existing.finishedAt = existing.finishedAt ?? next.finishedAt;
            existing.timesFinished = Math.max(existing.timesFinished, next.timesFinished);
            existing.tags = [...new Set([...existing.tags, ...next.tags])];
            existing.updatedAt = newer.updatedAt;
            // addedAt stays: docs are processed oldest first.
        }

        // Platforms owned become the household's digital copies.
        for (const platform of doc.platforms_owned ?? []) {
            const format = DIGITAL_FORMATS.has(platform) ? platform : "digital_other";
            const copyKey = `${owner.householdKey}|${ref.key}|${format}`;
            if (!copies.has(copyKey)) {
                copies.set(copyKey, {
                    householdKey: owner.householdKey,
                    titleKey: ref.key,
                    medium: "digital",
                    format,
                    addedByLegacyId: owner.legacyId,
                    addedAt: doc.$createdAt,
                });
            }
        }

        if (doc.plex_request && !requests.has(entryKey)) {
            requests.set(entryKey, { userLegacyId: owner.legacyId, titleKey: ref.key, createdAt: doc.$createdAt });
        }
    }

    // --- Fold the separate Ratings collection into entries ----------------------
    for (const r of input.ratings) {
        const kind = r.tmdb_type === "videogame" ? "igdb:video_game" : `tmdb:${r.tmdb_type}`;
        const entry = entries.get(`${r.user_id}|${kind}:${r.tmdb_id}`);
        if (!entry) { report.ratingsWithoutEntry++; continue; }
        report.ratingsFolded++;
        entry.rating ??= r.rating;
        entry.review ??= clean(r.review);
        entry.notes ??= clean(r.notes);
        entry.finishedAt ??= r.date_watched ?? null;
        entry.isFavorite ||= Boolean(r.is_favorite);
        entry.tags = [...new Set([...entry.tags, ...(r.tags ?? [])])];
        entry.timesFinished = Math.max(entry.timesFinished, (r.rewatch_count ?? 0) + (entry.status === "finished" ? 1 : 0));
        // A Ratings document only exists as a shared copy when it is public.
        if (r.is_public) entry.ratingVisibility = "friends";
    }

    const allEntries = [...entries.values()];
    for (const [legacyId, stats] of perUser) {
        report.perUser.push({
            legacyId,
            oldItems: stats.oldItems,
            merged: stats.merged,
            entries: allEntries.filter((e) => e.userLegacyId === legacyId).length,
        });
    }

    return {
        households: [...households.values()],
        users,
        titles: [...titles.values()],
        entries: allEntries,
        copies: [...copies.values()],
        requests: [...requests.values()],
        services: [...services.values()],
        report,
    };
}

/** Checks that must hold before anything is written. Returns problems found. */
export function verify(result: Result): string[] {
    const problems: string[] = [];
    const titleKeys = new Set(result.titles.map((t) => t.key));
    const userIds = new Set(result.users.map((u) => u.legacyId));
    const householdKeys = new Set(result.households.map((h) => h.key));

    for (const u of result.users) if (!householdKeys.has(u.householdKey)) problems.push(`user ${u.legacyId} has no household`);
    for (const e of result.entries) {
        if (!titleKeys.has(e.titleKey)) problems.push(`entry points at missing title ${e.titleKey}`);
        if (!userIds.has(e.userLegacyId)) problems.push(`entry points at missing user ${e.userLegacyId}`);
    }
    for (const c of result.copies) if (!titleKeys.has(c.titleKey)) problems.push(`copy points at missing title ${c.titleKey}`);

    const seen = new Set<string>();
    for (const e of result.entries) {
        const key = `${e.userLegacyId}|${e.titleKey}`;
        if (seen.has(key)) problems.push(`duplicate entry ${key}`);
        seen.add(key);
    }

    // Nothing may be lost: every old item is an entry, a merge, or a reported skip.
    const accounted = result.entries.length + result.report.duplicatesMerged + result.report.skipped.length;
    if (accounted !== result.report.oldItems) {
        problems.push(`${result.report.oldItems} old items but ${accounted} accounted for`);
    }
    for (const u of result.report.perUser) {
        if (u.entries + u.merged !== u.oldItems) problems.push(`user ${u.legacyId}: ${u.oldItems} items, ${u.entries} entries + ${u.merged} merged`);
    }
    return problems;
}
