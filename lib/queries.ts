// lib/queries.ts — what each screen reads.
//
// Every function takes the signed-in user and returns only what that user may
// see: their own entries, and their household's copies, services and Plex.
import "server-only";
import { cache } from "react";
import { and, asc, desc, eq, exists, gt, ilike, inArray, isNull, max, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CurrentUser } from "./auth";
import { findWords, type FoundTitle } from "./find";
import { andList } from "./game-night";
import { copyLabel, metaLine, STATUS_LABELS, today, type Kind, type Source, type Scope, type Status } from "./labels";
import { moodsOf, type Mood } from "./moods";
import type { PosterColors } from "./palette";
import { standing, type SeasonDates, type Standing } from "./progress";
import type { ReadEntry } from "./read-api";
import { genreTaste, suitEveryone } from "./taste";

type Viewer = Pick<CurrentUser, "id" | "householdId">;

// ---------------------------------------------------------------------------
// Household
// ---------------------------------------------------------------------------

export const getHousehold = cache(async (householdId: string) => {
    const [household] = await db.select().from(schema.households).where(eq(schema.households.id, householdId)).limit(1);
    const members = await db
        .select({ id: schema.users.id, name: schema.users.name, avatarUrl: schema.users.avatarUrl })
        .from(schema.users)
        .where(eq(schema.users.householdId, householdId))
        .orderBy(schema.users.createdAt);
    return { ...household, members };
});

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

// ---------------------------------------------------------------------------
// Where a title can be watched or played
// ---------------------------------------------------------------------------

export type ServiceBadge = {
    providerId: string;
    name: string;
    logoUrl: string | null;
    type: "stream" | "free" | "ads" | "rent" | "buy" | "included";
    /** True when the household pays for this service. */
    mine: boolean;
};
export type CopyBadge = { id: string; format: string; medium: "physical" | "digital"; platform: string | null; edition: string | null; photoIds: string[] };
export type Where = { services: ServiceBadge[]; copies: CopyBadge[]; onPlex: boolean };

const EMPTY: Where = { services: [], copies: [], onPlex: false };
const SUBSCRIPTION_TYPES = new Set(["stream", "free", "ads", "included"]);

/** The household's own Plex server, listed beside the streaming services for the titles on it. */
export const PLEX_SERVICE: ServiceBadge = { providerId: "plex", name: "Plex", logoUrl: "/logos/plex.svg", type: "stream", mine: true };

/** Plex, then services that come with a subscription (not rent or buy), the household's own first. */
export const subscriptionServices = (where: Where) => [
    ...(where.onPlex ? [PLEX_SERVICE] : []),
    ...dedupeServices(where.services.filter((s) => SUBSCRIPTION_TYPES.has(s.type))).sort((a, b) => Number(b.mine) - Number(a.mine)),
];

function dedupeServices(services: ServiceBadge[]): ServiceBadge[] {
    return [...new Map(services.map((s) => [s.providerId, s])).values()];
}

/** True when the household can start this now without paying for anything new. */
export const availableNow = (where: Where) =>
    where.onPlex || where.copies.length > 0 || where.services.some((s) => s.mine && SUBSCRIPTION_TYPES.has(s.type));

/** One line for lists: "Max", "On your shelf · 4K Blu-ray", "Owned on Steam · also on Game Pass". */
export function whereLine(where: Where): string {
    const parts: string[] = [];
    const physical = where.copies.filter((c) => c.medium === "physical");
    const digital = where.copies.filter((c) => c.medium === "digital");
    if (physical.length) parts.push(`On your shelf · ${[...new Set(physical.map(copyLabel))].join(", ")}`);
    // A game is owned on a store; an e-book is just owned.
    const isBook = (c: CopyBadge) => c.format === "ebook" || c.format === "audiobook";
    const stores = digital.filter((c) => !isBook(c));
    const books = digital.filter(isBook);
    if (stores.length) parts.push(`Owned on ${[...new Set(stores.map(copyLabel))].join(", ")}`);
    if (books.length) parts.push(`Owned as ${[...new Set(books.map(copyLabel))].join(", ").toLowerCase()}`);
    const mine = subscriptionServices(where).filter((s) => s.mine).map((s) => s.name);
    if (mine.length) parts.push(parts.length ? `also on ${mine.join(", ")}` : mine.join(", "));
    return parts.join(" · ");
}

/** The ids of the photos of each of the household's copies, oldest first. */
async function photoIds(viewer: Viewer, which?: SQL): Promise<Map<string, string[]>> {
    const rows = await db
        .select({ copyId: schema.copies.id, id: schema.photos.id })
        .from(schema.photos)
        .innerJoin(schema.copies, eq(schema.copies.id, schema.photos.copyId))
        .where(and(eq(schema.photos.householdId, viewer.householdId), which))
        .orderBy(schema.photos.createdAt);
    const out = new Map<string, string[]>();
    for (const { copyId, id } of rows) out.set(copyId, [...(out.get(copyId) ?? []), id]);
    return out;
}

export async function whereFor(viewer: Viewer, titleIds: string[]): Promise<Map<string, Where>> {
    const out = new Map<string, Where>();
    const ids = [...new Set(titleIds)];
    if (ids.length === 0) return out;
    const household = await getHousehold(viewer.householdId);
    const at = (id: string) => {
        let w = out.get(id);
        if (!w) out.set(id, (w = { services: [], copies: [], onPlex: false }));
        return w;
    };

    const [services, copies, photos, plex] = await Promise.all([
        db
            .select({
                titleId: schema.availability.titleId,
                providerId: schema.providers.id,
                name: schema.providers.name,
                logoUrl: schema.providers.logoUrl,
                type: schema.availability.type,
                mine: sql<boolean>`${schema.householdServices.providerId} is not null`,
            })
            .from(schema.availability)
            .innerJoin(schema.providers, eq(schema.providers.id, schema.availability.providerId))
            .leftJoin(
                schema.householdServices,
                and(eq(schema.householdServices.providerId, schema.providers.id), eq(schema.householdServices.householdId, viewer.householdId)),
            )
            .where(and(inArray(schema.availability.titleId, ids), eq(schema.availability.region, household.region)))
            .orderBy(schema.providers.name),
        db
            .select({ id: schema.copies.id, titleId: schema.copies.titleId, format: schema.copies.format, medium: schema.copies.medium, platform: schema.copies.platform, edition: schema.copies.edition })
            .from(schema.copies)
            .where(and(eq(schema.copies.householdId, viewer.householdId), inArray(schema.copies.titleId, ids)))
            .orderBy(schema.copies.addedAt),
        photoIds(viewer, inArray(schema.copies.titleId, ids)),
        db
            .select({ titleId: schema.plexItems.titleId })
            .from(schema.plexItems)
            .where(and(eq(schema.plexItems.householdId, viewer.householdId), inArray(schema.plexItems.titleId, ids))),
    ]);

    for (const { titleId, ...s } of services) at(titleId).services.push(s);
    for (const { titleId, ...c } of copies) at(titleId!).copies.push({ ...c, photoIds: photos.get(c.id) ?? [] });
    for (const { titleId } of plex) at(titleId).onPlex = true;
    return out;
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

const titleColumns = {
    id: schema.titles.id,
    kind: schema.titles.kind,
    name: schema.titles.name,
    year: schema.titles.year,
    posterUrl: schema.titles.posterUrl,
    posterColors: schema.titles.posterColors,
    runtimeMinutes: schema.titles.runtimeMinutes,
    details: schema.titles.details,
};

/** What a search of the library looks in: a book is as often remembered by who wrote it. */
const NAME_AND_AUTHORS = sql`(${schema.titles.name} || ' ' || coalesce(${schema.titles.details} ->> 'authors', ''))`;

const scopeCondition = (scope: Scope) => (scope === "none" ? isNull(schema.entries.status) : eq(schema.entries.status, scope));

export async function libraryCounts(viewer: Viewer, kind?: Kind): Promise<Record<Scope, number>> {
    const rows = await db
        .select({ scope: sql<Scope>`coalesce(${schema.entries.status}::text, 'none')`, count: sql<number>`count(*)::int` })
        .from(schema.entries)
        .innerJoin(schema.titles, eq(schema.titles.id, schema.entries.titleId))
        .where(and(eq(schema.entries.userId, viewer.id), kind ? eq(schema.titles.kind, kind) : undefined))
        .groupBy(schema.entries.status);
    const counts: Record<Scope, number> = { queued: 0, in_progress: 0, paused: 0, finished: 0, dropped: 0, none: 0 };
    for (const row of rows) counts[row.scope] = row.count;
    return counts;
}

export type LibrarySort = "recent" | "name" | "rating";
export const LIBRARY_PAGE = 60;

export async function libraryRows(
    viewer: Viewer,
    opts: { scope: Scope; kind?: Kind; q?: string; sort?: LibrarySort; favorites?: boolean; limit?: number },
) {
    const order =
        opts.sort === "name"
            ? [schema.titles.name]
            : opts.sort === "rating"
              ? [sql`${schema.entries.rating} desc nulls last`, schema.titles.name]
              : [desc(schema.entries.updatedAt), schema.titles.name];
    const rows = await db
        .select({
            ...titleColumns,
            status: schema.entries.status,
            rating: schema.entries.rating,
            isFavorite: schema.entries.isFavorite,
            season: schema.entries.season,
            episode: schema.entries.episode,
        })
        .from(schema.entries)
        .innerJoin(schema.titles, eq(schema.titles.id, schema.entries.titleId))
        .where(and(
            eq(schema.entries.userId, viewer.id),
            scopeCondition(opts.scope),
            opts.kind ? eq(schema.titles.kind, opts.kind) : undefined,
            opts.favorites ? eq(schema.entries.isFavorite, true) : undefined,
            opts.q ? ilike(NAME_AND_AUTHORS, `%${opts.q.replace(/[%_\\]/g, "\\$&")}%`) : undefined,
        ))
        .orderBy(...order)
        .limit((opts.limit ?? LIBRARY_PAGE) + 1);
    const where = await whereFor(viewer, rows.map((r) => r.id));
    return rows.map((r) => ({ ...r, where: where.get(r.id) ?? EMPTY }));
}

/** The database's side of plainWords(): no accents or apostrophes, other punctuation as single spaces. */
export const folded = (text: SQL) => sql`regexp_replace(lower(regexp_replace(normalize(${text}, NFD), ${"[\u0300-\u036f'’]"}, '', 'g')), '[^[:alnum:]]+', ' ', 'g')`;

/**
 * Titles matching what someone is typing: everything in their own library,
 * whatever its status, and everything their household owns or has on Plex.
 */
export async function findTitles(viewer: Viewer, query: string, limit = 12, kinds?: Kind[]): Promise<FoundTitle[]> {
    const words = findWords(query);
    if (words.length === 0) return [];
    const plain = folded(NAME_AND_AUTHORS);
    const mineToSee = or(
        sql`${schema.entries.id} is not null`,
        exists(db.select({ one: sql`1` }).from(schema.copies).where(and(eq(schema.copies.titleId, schema.titles.id), eq(schema.copies.householdId, viewer.householdId)))),
        exists(db.select({ one: sql`1` }).from(schema.plexItems).where(and(eq(schema.plexItems.titleId, schema.titles.id), eq(schema.plexItems.householdId, viewer.householdId)))),
    );
    const rows = await db
        .select({ ...titleColumns, status: schema.entries.status })
        .from(schema.titles)
        .leftJoin(schema.entries, and(eq(schema.entries.titleId, schema.titles.id), eq(schema.entries.userId, viewer.id)))
        .where(and(mineToSee, kinds && inArray(schema.titles.kind, kinds), ...words.map((word) => sql`${plain} like ${`%${word}%`}`)))
        // Names that start with the query, then names with a word that does, then the rest.
        .orderBy(
            sql`case when ltrim(${plain}) like ${`${words.join(" ")}%`} then 0 when ' ' || ${plain} like ${`% ${words[0]}%`} then 1 else 2 end`,
            sql`${schema.entries.id} is null`,
            schema.titles.name,
        )
        .limit(limit);
    const where = await whereFor(viewer, rows.map((r) => r.id));
    return rows.map((r) => ({
        id: r.id,
        name: r.name,
        posterUrl: r.posterUrl,
        meta: metaLine(r),
        note: [r.status && STATUS_LABELS[r.status], whereLine(where.get(r.id) ?? EMPTY)].filter(Boolean).join(" · "),
    }));
}

// ---------------------------------------------------------------------------
// Tonight
// ---------------------------------------------------------------------------

export type TonightPick = {
    id: string;
    kind: Kind;
    name: string;
    year: number | null;
    posterUrl: string | null;
    posterColors: PosterColors | null;
    runtimeMinutes: number | null;
    details: schema.TitleDetails;
    moods: Mood[];
    /** Easy to follow while doing something else. */
    easy: boolean;
    where: Where;
};

/**
 * Queued titles the household can start right now. With `together`, only
 * titles every member of the household has queued.
 */
export async function tonightPicks(viewer: Viewer, together: boolean): Promise<{ picks: TonightPick[]; queued: number }> {
    const household = await getHousehold(viewer.householdId);
    const memberIds = together ? household.members.map((m) => m.id) : [viewer.id];
    const rows = await db
        .select({
            ...titleColumns,
            labels: schema.titles.moods,
            // Their own word on it, if they gave one: the viewer's, not somebody else's.
            ownMoods: sql<string[] | null>`(array_agg(to_jsonb(${schema.entries.moods})) filter (where ${schema.entries.userId} = ${viewer.id}))[1]`,
            addedAt: sql<Date>`min(${schema.entries.addedAt})`,
        })
        .from(schema.entries)
        .innerJoin(schema.titles, eq(schema.titles.id, schema.entries.titleId))
        .where(and(inArray(schema.entries.userId, memberIds), eq(schema.entries.status, "queued")))
        .groupBy(schema.titles.id)
        .having(sql`count(distinct ${schema.entries.userId}) = ${memberIds.length}`)
        .orderBy(sql`min(${schema.entries.addedAt}) desc`);
    const where = await whereFor(viewer, rows.map((r) => r.id));
    const picks = rows.map(({ labels, ownMoods, ...r }) => ({ ...r, moods: moodsOf(ownMoods, labels), easy: labels?.attention === "easy", where: where.get(r.id) ?? EMPTY })).filter((r) => availableNow(r.where));
    return { picks, queued: rows.length };
}

/**
 * Films and shows only some of the household have queued, that can be started
 * now and suit everyone, best first. One that anybody has started, finished or
 * given up on is left out.
 */
export async function picksForAll(viewer: Viewer, most = 12): Promise<(TonightPick & { queuedBy: string })[]> {
    const { titles: t, entries: e } = schema;
    const { members } = await getHousehold(viewer.householdId);
    const library = await db
        .select({ userId: e.userId, titleId: t.id, kind: t.kind, source: t.source, sourceId: t.sourceId, name: t.name, genres: t.genres, status: e.status, rating: e.rating, isFavorite: e.isFavorite })
        .from(e)
        .innerJoin(t, eq(t.id, e.titleId))
        .where(inArray(e.userId, members.map((m) => m.id)));
    const tastes = members.map((m) => genreTaste(library.filter((r) => r.userId === m.id)));
    const byTitle = new Map<string, typeof library>();
    for (const r of library) if (r.kind === "movie" || r.kind === "tv") byTitle.set(r.titleId, [...(byTitle.get(r.titleId) ?? []), r]);
    const wanted = [...byTitle.values()].flatMap((rows) => {
        const queued = rows.filter((r) => r.status === "queued");
        const open = rows.every((r) => (r.status === "queued" || r.status === null) && (r.rating ?? 10) > 4);
        return open && queued.length > 0 && queued.length < members.length ? [{ ...rows[0], by: queued.map((r) => r.userId) }] : [];
    });
    const where = await whereFor(viewer, wanted.map((r) => r.titleId));
    const chosen = suitEveryone(wanted.filter((r) => availableNow(where.get(r.titleId) ?? EMPTY)), tastes).slice(0, most);
    if (chosen.length === 0) return [];
    const rows = await db.select({ ...titleColumns, labels: t.moods }).from(t).where(inArray(t.id, chosen.map((c) => c.titleId)));
    return chosen.flatMap((c) => {
        const row = rows.find((r) => r.id === c.titleId);
        if (!row) return [];
        const { labels, ...title } = row;
        const names = c.by.map((id) => (id === viewer.id ? "your" : `${firstName(members.find((m) => m.id === id)!.name)}'s`));
        return [{ ...title, moods: moodsOf(null, labels), easy: labels?.attention === "easy", where: where.get(c.titleId) ?? EMPTY, queuedBy: `In ${andList(names)} queue` }];
    });
}

export type UpNextRow = {
    id: string;
    kind: Kind;
    name: string;
    posterUrl: string | null;
    season: number | null;
    episode: number | null;
    /** Null for anything but a show. */
    show: Standing | null;
    where: Where;
};

/** Every season's date, and the dates of the episodes in those that have been read, by title. */
export async function seasonDates(titleIds: string[]): Promise<Map<string, SeasonDates[]>> {
    const byTitle = new Map<string, SeasonDates[]>();
    if (titleIds.length === 0) return byTitle;
    const rows = await db
        .select({
            titleId: schema.seasons.titleId,
            number: schema.seasons.number,
            airDate: schema.seasons.airDate,
            episodeDates: sql<Record<string, string | null> | null>`(select jsonb_object_agg(e->>'number', e->>'airDate') from jsonb_array_elements(${schema.seasons.episodes}) e)`,
        })
        .from(schema.seasons)
        .where(inArray(schema.seasons.titleId, titleIds));
    for (const { titleId, ...season } of rows) byTitle.set(titleId, [...(byTitle.get(titleId) ?? []), season]);
    return byTitle;
}

/** Where the viewer stands in one show today. */
export async function showStanding(viewer: Viewer, title: { id: string; details: schema.TitleDetails }): Promise<Standing> {
    const [[entry], dates] = await Promise.all([
        db
            .select({ status: schema.entries.status, season: schema.entries.season, episode: schema.entries.episode, finishedAt: schema.entries.finishedAt })
            .from(schema.entries)
            .where(and(eq(schema.entries.userId, viewer.id), eq(schema.entries.titleId, title.id)))
            .limit(1),
        seasonDates([title.id]),
    ]);
    return standing(entry ?? { status: null, season: null, episode: null, finishedAt: null }, title.details, dates.get(title.id) ?? [], today());
}

const UP_NEXT_SHOWN = 12;

/**
 * What the viewer is part-way through, and finished shows with something new to
 * watch. What can be watched now comes first, then what has a date. A show with
 * nothing more to watch and no date is left out until it has one.
 */
export async function upNext(viewer: Viewer, limit = UP_NEXT_SHOWN): Promise<UpNextRow[]> {
    const rows = await db
        .select({ ...titleColumns, status: schema.entries.status, season: schema.entries.season, episode: schema.entries.episode, finishedAt: schema.entries.finishedAt })
        .from(schema.entries)
        .innerJoin(schema.titles, eq(schema.titles.id, schema.entries.titleId))
        .where(and(eq(schema.entries.userId, viewer.id), or(eq(schema.entries.status, "in_progress"), and(eq(schema.entries.status, "finished"), eq(schema.titles.kind, "tv")))))
        .orderBy(desc(schema.entries.updatedAt));
    const dates = await seasonDates(rows.filter((r) => r.kind === "tv").map((r) => r.id));
    const now = today();
    /** 0 can be watched now, 1 has a date, 2 has nothing to show. */
    const rank = (r: { status: Status | null; show: Standing | null }) => {
        if (!r.show?.progress) return r.status === "in_progress" ? 0 : 2;
        return r.show.next?.aired ? 0 : r.show.next?.airDate ? 1 : 2;
    };
    const shown = rows
        .map((r) => ({ ...r, show: r.kind === "tv" ? standing(r, r.details, dates.get(r.id) ?? [], now) : null }))
        .filter((r) => rank(r) < 2)
        .sort((a, b) => rank(a) - rank(b))
        .slice(0, limit);
    const where = await whereFor(viewer, shown.map((r) => r.id));
    return shown.map((r) => ({
        id: r.id,
        kind: r.kind,
        name: r.name,
        posterUrl: r.posterUrl,
        season: r.season,
        episode: r.episode,
        show: r.show,
        where: where.get(r.id) ?? EMPTY,
    }));
}

/** What reached the household's Plex server lately, newest first, whether or not anybody tracks it. */
export async function newOnPlex(viewer: Viewer, days = 30, limit = 20) {
    return db
        .select({ ...titleColumns, source: schema.titles.source, refreshedAt: schema.titles.refreshedAt, about: schema.titles.about, addedAt: sql<Date>`${schema.plexItems.addedAt}`.mapWith(schema.plexItems.addedAt) })
        .from(schema.plexItems)
        .innerJoin(schema.titles, eq(schema.titles.id, schema.plexItems.titleId))
        .where(and(eq(schema.plexItems.householdId, viewer.householdId), gt(schema.plexItems.addedAt, sql`now() - make_interval(days => ${days})`)))
        .orderBy(desc(schema.plexItems.addedAt), schema.titles.name)
        .limit(limit);
}

export type ServiceChange = { titleId: string; name: string; provider: string; change: "added" | "removed"; at: Date; status: Status | null };

/** Recent arrivals and departures on the household's own services, for titles the viewer tracks. */
export async function serviceChanges(viewer: Viewer, days = 30): Promise<ServiceChange[]> {
    const household = await getHousehold(viewer.householdId);
    return db
        .select({
            titleId: schema.titles.id,
            name: schema.titles.name,
            provider: schema.providers.name,
            change: schema.availabilityEvents.change,
            at: schema.availabilityEvents.at,
            status: schema.entries.status,
        })
        .from(schema.availabilityEvents)
        .innerJoin(schema.titles, eq(schema.titles.id, schema.availabilityEvents.titleId))
        .innerJoin(schema.providers, eq(schema.providers.id, schema.availabilityEvents.providerId))
        .innerJoin(
            schema.householdServices,
            and(eq(schema.householdServices.providerId, schema.providers.id), eq(schema.householdServices.householdId, viewer.householdId)),
        )
        .innerJoin(schema.entries, and(eq(schema.entries.titleId, schema.titles.id), eq(schema.entries.userId, viewer.id)))
        .where(and(
            eq(schema.availabilityEvents.region, household.region),
            inArray(schema.availabilityEvents.type, ["stream", "free", "ads", "included"]),
            gt(schema.availabilityEvents.at, sql`now() - make_interval(days => ${days})`),
            sql`(${schema.entries.status} is null or ${schema.entries.status} in ('queued', 'in_progress', 'paused'))`,
        ))
        .orderBy(desc(schema.availabilityEvents.at))
        .limit(8);
}

// ---------------------------------------------------------------------------
// One title
// ---------------------------------------------------------------------------

export async function getTitle(titleId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(titleId)) return null;
    const [title] = await db.select().from(schema.titles).where(eq(schema.titles.id, titleId)).limit(1);
    return title ?? null;
}

/** A show's seasons without their episodes, specials last. */
export async function titleSeasons(titleId: string) {
    return db
        .select({
            number: schema.seasons.number,
            name: schema.seasons.name,
            overview: schema.seasons.overview,
            airDate: schema.seasons.airDate,
            posterUrl: schema.seasons.posterUrl,
            episodeCount: schema.seasons.episodeCount,
        })
        .from(schema.seasons)
        .where(eq(schema.seasons.titleId, titleId))
        .orderBy(sql`${schema.seasons.number} = 0`, asc(schema.seasons.number));
}

/** How far through a show the viewer is. */
export async function showPosition(viewer: Viewer, titleId: string) {
    const [entry] = await db
        .select({ season: schema.entries.season, episode: schema.entries.episode })
        .from(schema.entries)
        .where(and(eq(schema.entries.userId, viewer.id), eq(schema.entries.titleId, titleId)))
        .limit(1);
    return entry ?? { season: null, episode: null };
}

export async function titlePage(viewer: Viewer, titleId: string) {
    const [[entry], others, where, [request]] = await Promise.all([
        db.select().from(schema.entries).where(and(eq(schema.entries.userId, viewer.id), eq(schema.entries.titleId, titleId))).limit(1),
        // What the rest of the household thinks; a household shares a sofa.
        db
            .select({ name: schema.users.name, status: schema.entries.status, rating: schema.entries.rating })
            .from(schema.entries)
            .innerJoin(schema.users, eq(schema.users.id, schema.entries.userId))
            .where(and(eq(schema.entries.titleId, titleId), eq(schema.users.householdId, viewer.householdId), sql`${schema.users.id} <> ${viewer.id}`)),
        whereFor(viewer, [titleId]),
        db
            .select({ status: schema.requests.status })
            .from(schema.requests)
            .where(and(eq(schema.requests.userId, viewer.id), eq(schema.requests.titleId, titleId)))
            .orderBy(desc(schema.requests.createdAt))
            .limit(1),
    ]);
    return { entry: entry ?? null, others, where: where.get(titleId) ?? EMPTY, request: request ?? null };
}

// ---------------------------------------------------------------------------
// Shelf
// ---------------------------------------------------------------------------

export type ShelfCopy = {
    copyId: string;
    photoIds: string[];
    format: string;
    medium: "physical" | "digital";
    platform: string | null;
    edition: string | null;
    label: string | null;
    /** Who has it, when somebody borrowed it. */
    lentTo: string | null;
    /** The box set it came in. */
    boxName: string | null;
    titleId: string | null;
    kind: Kind | null;
    name: string | null;
    year: number | null;
    posterUrl: string | null;
    posterColors: PosterColors | null;
    details: schema.TitleDetails | null;
    genres: string[] | null;
    runtimeMinutes: number | null;
    myStatus: Status | null;
};

const BOX_NAME = sql<string | null>`(select box.label from copies box where box.id = ${schema.copies.boxSetId})`;

export async function shelf(viewer: Viewer) {
    const [copies, photos, [{ services }], plays] = await Promise.all([
        db
            .select({
                copyId: schema.copies.id,
                format: schema.copies.format,
                medium: schema.copies.medium,
                platform: schema.copies.platform,
                edition: schema.copies.edition,
                label: schema.copies.label,
                lentTo: schema.copies.lentTo,
                boxName: BOX_NAME,
                titleId: schema.titles.id,
                kind: schema.titles.kind,
                name: schema.titles.name,
                year: schema.titles.year,
                posterUrl: schema.titles.posterUrl,
                posterColors: schema.titles.posterColors,
                details: schema.titles.details,
                genres: schema.titles.genres,
                runtimeMinutes: schema.titles.runtimeMinutes,
                myStatus: schema.entries.status,
            })
            .from(schema.copies)
            .leftJoin(schema.titles, eq(schema.titles.id, schema.copies.titleId))
            .leftJoin(schema.entries, and(eq(schema.entries.titleId, schema.copies.titleId), eq(schema.entries.userId, viewer.id)))
            // What is in a box stands on the shelf; the box itself would only be there twice.
            .where(and(eq(schema.copies.householdId, viewer.householdId), sql`not exists (select 1 from copies inside where inside.box_set_id = ${schema.copies.id})`))
            .orderBy(sql`coalesce(${schema.titles.name}, ${schema.copies.label})`),
        photoIds(viewer),
        db.select({ services: sql<number>`count(*)::int` }).from(schema.householdServices).where(eq(schema.householdServices.householdId, viewer.householdId)),
        db
            .select({ titleId: schema.plays.titleId, count: sql<number>`count(*)::int`, last: sql<Date>`max(${schema.plays.playedAt})` })
            .from(schema.plays)
            .where(eq(schema.plays.householdId, viewer.householdId))
            .groupBy(schema.plays.titleId),
    ]);
    return { copies: copies.map((c) => ({ ...c, photoIds: photos.get(c.copyId) ?? [] })) as ShelfCopy[], services, plays: new Map(plays.map((p) => [p.titleId, p])) };
}

/** One of the household's copies, matched to a title or not. */
export async function getCopy(viewer: Viewer, copyId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(copyId)) return null;
    const [copy] = await db
        .select()
        .from(schema.copies)
        .where(and(eq(schema.copies.id, copyId), eq(schema.copies.householdId, viewer.householdId)))
        .limit(1);
    return copy ? { ...copy, photoIds: (await photoIds(viewer, eq(schema.copies.id, copy.id))).get(copy.id) ?? [] } : null;
}

/** The box a copy came in, and what is in the box when the copy is one. */
export async function boxOf(viewer: Viewer, copy: { id: string; boxSetId: string | null }) {
    const c = schema.copies;
    const [[box], inside] = await Promise.all([
        copy.boxSetId ? db.select({ id: c.id, label: c.label }).from(c).where(and(eq(c.id, copy.boxSetId), eq(c.householdId, viewer.householdId))).limit(1) : [],
        db
            .select({ id: c.id, titleId: schema.titles.id, name: schema.titles.name })
            .from(c)
            .innerJoin(schema.titles, eq(schema.titles.id, c.titleId))
            .where(and(eq(c.boxSetId, copy.id), eq(c.householdId, viewer.householdId)))
            .orderBy(schema.titles.year, schema.titles.name),
    ]);
    return { box: box ?? null, inside };
}

/** What to call a copy after it is gone: "the PS5 disc of Hades". */
export async function copyName(viewer: Viewer, copyId: string): Promise<string> {
    const [copy] = await db
        .select({ format: schema.copies.format, platform: schema.copies.platform, label: schema.copies.label, title: schema.titles.name })
        .from(schema.copies)
        .leftJoin(schema.titles, eq(schema.titles.id, schema.copies.titleId))
        .where(and(eq(schema.copies.id, copyId), eq(schema.copies.householdId, viewer.householdId)))
        .limit(1);
    return copy ? `the ${copyLabel(copy)} copy of ${copy.title ?? copy.label ?? "something unmatched"}` : "a copy";
}

/** One of the household's photos, as a JPEG. */
export async function getPhoto(viewer: Viewer, photoId: string): Promise<Buffer | null> {
    if (!/^[0-9a-f-]{36}$/i.test(photoId)) return null;
    const [photo] = await db
        .select({ jpeg: schema.photos.jpeg })
        .from(schema.photos)
        .where(and(eq(schema.photos.id, photoId), eq(schema.photos.householdId, viewer.householdId)))
        .limit(1);
    return photo?.jpeg ?? null;
}

// ---------------------------------------------------------------------------
// Board games
// ---------------------------------------------------------------------------

/** Every board game the household owns, with when it was last played. */
export async function ownedBoardGames(viewer: Viewer) {
    return db
        .select({ ...titleColumns, lastPlayed: max(schema.plays.playedAt) })
        .from(schema.titles)
        .leftJoin(schema.plays, and(eq(schema.plays.titleId, schema.titles.id), eq(schema.plays.householdId, viewer.householdId)))
        .where(and(
            eq(schema.titles.kind, "board_game"),
            exists(db.select({ one: sql`1` }).from(schema.copies).where(and(eq(schema.copies.titleId, schema.titles.id), eq(schema.copies.householdId, viewer.householdId)))),
        ))
        .groupBy(schema.titles.id)
        .orderBy(schema.titles.name);
}

/** The household's plays of a game, newest first. */
export async function playsOf(viewer: Viewer, titleId: string) {
    return db
        .select({ id: schema.plays.id, playedAt: schema.plays.playedAt, durationMinutes: schema.plays.durationMinutes, players: schema.plays.players, notes: schema.plays.notes })
        .from(schema.plays)
        .where(and(eq(schema.plays.householdId, viewer.householdId), eq(schema.plays.titleId, titleId)))
        .orderBy(desc(schema.plays.playedAt), desc(schema.plays.id));
}

/** Guests from the household's latest plays of any game, the most recent first. */
export async function recentGuests(viewer: Viewer, most = 6): Promise<string[]> {
    const rows = await db.select({ players: schema.plays.players }).from(schema.plays).where(eq(schema.plays.householdId, viewer.householdId)).orderBy(desc(schema.plays.playedAt)).limit(50);
    const names = new Map<string, string>();
    for (const { guestName } of rows.flatMap((r) => r.players)) if (guestName && !names.has(guestName.toLowerCase())) names.set(guestName.toLowerCase(), guestName);
    return [...names.values()].slice(0, most);
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/** True when the household pays for a PlayStation Plus tier. */
export async function hasPsPlus(viewer: Viewer): Promise<boolean> {
    const rows = await db
        .select({ id: schema.providers.id })
        .from(schema.householdServices)
        .innerJoin(schema.providers, eq(schema.providers.id, schema.householdServices.providerId))
        .where(and(eq(schema.householdServices.householdId, viewer.householdId), eq(schema.providers.source, "playstation")))
        .limit(1);
    return rows.length > 0;
}

export async function serviceChoices(viewer: Viewer) {
    return db
        .select({
            id: schema.providers.id,
            source: schema.providers.source,
            name: schema.providers.name,
            logoUrl: schema.providers.logoUrl,
            mine: sql<boolean>`${schema.householdServices.providerId} is not null`,
        })
        .from(schema.providers)
        .leftJoin(
            schema.householdServices,
            and(eq(schema.householdServices.providerId, schema.providers.id), eq(schema.householdServices.householdId, viewer.householdId)),
        )
        .orderBy(schema.providers.name);
}

// ---------------------------------------------------------------------------
// Discover
// ---------------------------------------------------------------------------

/** For search results: which of them already have a title row, and the viewer's status on each. */
export async function knownTitles(viewer: Viewer, keys: { kind: Kind; source: Source; sourceId: string }[]) {
    const out = new Map<string, { id: string; status: Status | null; tracked: boolean; where: Where; refreshedAt: Date | null }>();
    if (keys.length === 0) return out;
    const rows = await db
        .select({
            id: schema.titles.id,
            kind: schema.titles.kind,
            source: schema.titles.source,
            sourceId: schema.titles.sourceId,
            status: schema.entries.status,
            entryId: schema.entries.id,
            refreshedAt: schema.titles.refreshedAt,
        })
        .from(schema.titles)
        .leftJoin(schema.entries, and(eq(schema.entries.titleId, schema.titles.id), eq(schema.entries.userId, viewer.id)))
        .where(sql`(${schema.titles.source}::text, ${schema.titles.kind}::text, ${schema.titles.sourceId}) in ${sql.raw("(")}${sql.join(
            keys.map((k) => sql`(${k.source}, ${k.kind}, ${k.sourceId})`),
            sql`, `,
        )}${sql.raw(")")}`);
    const where = await whereFor(viewer, rows.map((r) => r.id));
    for (const r of rows) {
        out.set(`${r.source}:${r.kind}:${r.sourceId}`, { id: r.id, status: r.status, tracked: r.entryId !== null, where: where.get(r.id) ?? EMPTY, refreshedAt: r.refreshedAt });
    }
    return out;
}

// ---------------------------------------------------------------------------
// The read API (app/api/read/watchlist)
// ---------------------------------------------------------------------------

/** Someone by email, id, or the id they had in Watchlist. The caller decides whether they may be read. */
export async function readableUser(ref: string) {
    const isId = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(ref);
    const [user] = await db
        .select({ id: schema.users.id, householdId: schema.users.householdId, email: schema.users.email, name: schema.users.name, legacyId: schema.users.legacyId })
        .from(schema.users)
        .where(or(eq(schema.users.email, ref.toLowerCase()), sql`lower(${schema.users.legacyId}) = ${ref.toLowerCase()}`, isId ? eq(schema.users.id, ref) : undefined))
        .limit(1);
    return user ?? null;
}

/** Everything the viewer tracks of these kinds, whatever its status. */
export async function readEntries(viewer: Viewer, kinds: Kind[]): Promise<ReadEntry[]> {
    return db
        .select({
            id: schema.entries.id,
            titleId: schema.titles.id,
            kind: schema.titles.kind,
            source: schema.titles.source,
            sourceId: schema.titles.sourceId,
            name: schema.titles.name,
            year: schema.titles.year,
            genres: schema.titles.genres,
            overview: schema.titles.overview,
            posterUrl: schema.titles.posterUrl,
            runtimeMinutes: schema.titles.runtimeMinutes,
            details: schema.titles.details,
            // Only the score: the rest of `about` is large.
            score: sql<number | null>`(${schema.titles.about} -> 'score' ->> 'value')::float8`,
            status: schema.entries.status,
            rating: schema.entries.rating,
            review: schema.entries.review,
            tags: schema.entries.tags,
            isFavorite: schema.entries.isFavorite,
            season: schema.entries.season,
            episode: schema.entries.episode,
            finishedAt: schema.entries.finishedAt,
            timesFinished: schema.entries.timesFinished,
            addedAt: schema.entries.addedAt,
            updatedAt: schema.entries.updatedAt,
            plexRequested: sql<boolean>`exists (select 1 from ${schema.requests} where ${schema.requests.userId} = ${schema.entries.userId} and ${schema.requests.titleId} = ${schema.entries.titleId} and ${schema.requests.status} = 'open')`,
        })
        .from(schema.entries)
        .innerJoin(schema.titles, eq(schema.titles.id, schema.entries.titleId))
        .where(and(eq(schema.entries.userId, viewer.id), inArray(schema.titles.kind, kinds)))
        .orderBy(desc(schema.entries.updatedAt), schema.titles.name);
}

/** The subscriptions the household pays for. */
export async function householdSubscriptions(viewer: Viewer) {
    return db
        .select({ source: schema.providers.source, sourceId: schema.providers.sourceId, name: schema.providers.name })
        .from(schema.householdServices)
        .innerJoin(schema.providers, eq(schema.providers.id, schema.householdServices.providerId))
        .where(eq(schema.householdServices.householdId, viewer.householdId))
        .orderBy(schema.providers.name);
}
