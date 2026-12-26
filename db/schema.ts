// db/schema.ts
//
// The Media Library data model. The reasoning behind it is in
// docs/plan.md; the short version:
//
//   - A title exists once, shared by everyone.
//   - Things you own (copies, subscriptions, Plex) belong to the household.
//   - Status, rating and progress belong to the person.
//   - Owning something is separate from planning to watch or play it.

import { sql } from "drizzle-orm";
import {
    boolean,
    check,
    customType,
    date,
    index,
    integer,
    jsonb,
    numeric,
    pgEnum,
    pgTable,
    primaryKey,
    text,
    timestamp,
    uniqueIndex,
    uuid,
} from "drizzle-orm/pg-core";
import type { MoodLabels } from "../lib/moods";
import type { PosterColors } from "../lib/palette";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const titleKind = pgEnum("title_kind", ["movie", "tv", "video_game", "board_game", "book", "comic"]);
export const titleSource = pgEnum("title_source", ["tmdb", "igdb", "bgg", "openlibrary", "metron"]);
export const userRole = pgEnum("user_role", ["admin", "member"]);
export const friendshipStatus = pgEnum("friendship_status", ["pending", "accepted"]);

/** No status at all means "in my library, no plans". */
export const entryStatus = pgEnum("entry_status", ["queued", "in_progress", "paused", "finished", "dropped"]);
export const ratingVisibility = pgEnum("rating_visibility", ["private", "friends"]);

export const copyMedium = pgEnum("copy_medium", ["physical", "digital"]);
export const copyFormat = pgEnum("copy_format", [
    "bluray_4k",
    "bluray",
    "dvd",
    "game_disc",
    "game_cartridge",
    "board_game",
    "steam",
    "xbox",
    "playstation",
    "switch",
    "epic",
    "gog",
    "digital_other",
    "hardcover",
    "paperback",
    "ebook",
    "audiobook",
    /** A single issue. */
    "comic_issue",
    /** Any comic sold as a book: a graphic novel, a collection, a volume of manga. */
    "graphic_novel",
]);
export const copyCondition = pgEnum("copy_condition", ["new", "mint", "excellent", "good", "fair", "poor"]);

/**
 * Where a provider row comes from. Game subscriptions sit beside the streaming
 * services, one provider per tier: "Game Pass (Console)", "PC Game Pass",
 * "PS Plus Extra", "PS Plus Premium".
 */
export const providerSource = pgEnum("provider_source", ["tmdb", "xbox", "playstation"]);
/**
 * `stream` is a video subscription; `included` is a game that comes with a game
 * subscription (Game Pass, PS Plus).
 */
export const availabilityType = pgEnum("availability_type", ["stream", "free", "ads", "rent", "buy", "included"]);
export const availabilityChange = pgEnum("availability_change", ["added", "removed"]);
export const requestStatus = pgEnum("request_status", ["open", "fulfilled", "declined"]);
export const suggestionFeedback = pgEnum("suggestion_feedback", [
    "none",
    "added",
    "seen_it",
    "not_interested",
    "more_like_this",
]);

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export const households = pgTable("households", {
    id: id(),
    name: text("name").notNull(),
    /** ISO 3166-1 alpha-2, used for streaming availability. */
    region: text("region").notNull().default("US"),
    hasPlex: boolean("has_plex").notNull().default(false),
    createdAt: createdAt(),
});

export const users = pgTable(
    "users",
    {
        id: id(),
        householdId: uuid("household_id").notNull().references(() => households.id),
        /** Google's stable account id. Empty until the person first signs in here. */
        googleId: text("google_id"),
        /** Stored lower-case. Migrated accounts are matched on this at first sign-in. */
        email: text("email").notNull(),
        name: text("name").notNull(),
        avatarUrl: text("avatar_url"),
        role: userRole("role").notNull().default("member"),
        canRequestPlex: boolean("can_request_plex").notNull().default(false),
        steamId: text("steam_id"),
        /** Their name on BoardGameGeek, for bringing their games and plays in. */
        bggUsername: text("bgg_username"),
        /** The account on the Plex server this person watches with. An admin says which. */
        plexAccountId: text("plex_account_id"),
        /** What Plex saw up to here is in the person's library already, or was from before they were linked. */
        plexWatchedTo: timestamp("plex_watched_to", { withTimezone: true }),
        /** Who sees a title's rating when this person first gives one. Each rating can then be changed by itself. */
        ratingVisibility: ratingVisibility("rating_visibility").notNull().default("private"),
        /** The id this account had in the old Appwrite-based Watchlist, if any. */
        legacyId: text("legacy_id"),
        createdAt: createdAt(),
        lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    },
    (t) => [
        uniqueIndex("users_email_unique").on(t.email),
        uniqueIndex("users_google_id_unique").on(t.googleId),
        index("users_household_idx").on(t.householdId),
    ],
);

/**
 * A signed-in browser. The cookie holds a random token; only its SHA-256 hash is
 * stored, so a copy of this table cannot be used to sign in.
 */
export const sessions = pgTable(
    "sessions",
    {
        tokenHash: text("token_hash").primaryKey(),
        userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
        expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
        createdAt: createdAt(),
    },
    (t) => [index("sessions_user_idx").on(t.userId)],
);

/**
 * One row for each pair of people. `userId` asked, `friendId` was asked; once it
 * is accepted, the order means nothing.
 */
export const friendships = pgTable(
    "friendships",
    {
        userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
        friendId: uuid("friend_id").notNull().references(() => users.id, { onDelete: "cascade" }),
        status: friendshipStatus("status").notNull().default("pending"),
        createdAt: createdAt(),
    },
    (t) => [
        primaryKey({ columns: [t.userId, t.friendId] }),
        // Two people who ask each other still share one row.
        uniqueIndex("friendships_pair_unique").on(sql`least(${t.userId}, ${t.friendId})`, sql`greatest(${t.userId}, ${t.friendId})`),
        index("friendships_friend_idx").on(t.friendId),
    ],
);

/**
 * A link that lets one new person sign up, and makes them a friend of whoever
 * sent it. The token is kept as it is, unlike a session's, so that the link can
 * be shown again: all it can do is create one new, empty account.
 */
export const invites = pgTable(
    "invites",
    {
        id: id(),
        token: text("token").notNull(),
        createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "cascade" }),
        /** Who it is for, in the sender's words. */
        label: text("label"),
        createdAt: createdAt(),
        expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
        usedAt: timestamp("used_at", { withTimezone: true }),
        usedBy: uuid("used_by").references(() => users.id, { onDelete: "set null" }),
    },
    (t) => [uniqueIndex("invites_token_unique").on(t.token), index("invites_created_by_idx").on(t.createdBy)],
);

// ---------------------------------------------------------------------------
// Titles
// ---------------------------------------------------------------------------

/** What only one kind of title has. */
export type TitleDetails = {
    // tv
    seasons?: number;
    episodes?: number;
    showStatus?: string;
    /** Episodes in each numbered season, season 1 first. */
    seasonEpisodes?: number[];
    /** The latest episode to air, and the first that has not, as of the last read. */
    lastEpisode?: { season: number; episode: number };
    nextEpisode?: { season: number; episode: number; airDate?: string };
    // video games
    platforms?: string[];
    // board games
    minPlayers?: number;
    maxPlayers?: number;
    /** The player counts BoardGameGeek's voters call best, and those they would play at. */
    bestWith?: number[];
    goodWith?: number[];
    /** Minutes, when the box gives a range. `runtimeMinutes` holds the longer one. */
    minMinutes?: number;
    minAge?: number;
    /** 1 (light) to 5 (heavy). */
    complexity?: number;
    /** An expansion cannot be played by itself. */
    isExpansion?: boolean;
    /** The cover at full size: `posterUrl` is only 150 pixels tall for a board game. */
    imageUrl?: string;
    // books and comics
    /** Up to three, for lists. A comic's are its writers. */
    authors?: string[];
    pages?: number;
};

export type Person = {
    name: string;
    /** The part they play. */
    role?: string;
    photoUrl?: string;
    /** For a show: how many episodes they are in. */
    episodes?: number;
};

/**
 * Everything only the title's own page shows. It lives apart from `details`
 * because lists read `details` for every row, and a cast list is large.
 */
export type TitleAbout = {
    /** Which ABOUT_VERSION of lib/about.ts wrote this. An older one is read again. */
    version?: number;
    imdbId?: string;
    /**
     * The critics' score, 0 to 100. Null when there is none; missing when it has
     * never been asked for, because OMDB_API_KEY was not set.
     */
    rottenTomatoes?: number | null;
    tagline?: string;
    originalName?: string;
    /** ISO 639-1. */
    language?: string;
    /** ISO 3166-1 alpha-2. */
    countries?: string[];
    /** Films and shows: by region ("US": "PG-13"). Games: by board ("ESRB": "M"). */
    ageRatings?: Record<string, string>;
    /** What the source's own users think, out of 10. */
    score?: { value: number; votes: number };
    /** On YouTube; `key` is the video's id there. */
    trailers?: { name: string; key: string }[];
    links?: { label: string; url: string }[];
    // movies and shows
    cast?: Person[];
    crew?: { job: string; names: string[] }[];
    studios?: string[];
    networks?: string[];
    collection?: string;
    /** US dollars. */
    budget?: number;
    revenue?: number;
    lastAired?: string;
    nextEpisode?: { season: number; episode: number; name?: string; airDate?: string };
    /** Stills from a film or show, or a game's screenshots. */
    screenshots?: string[];
    // video games
    storyline?: string;
    developers?: string[];
    publishers?: string[];
    modes?: string[];
    perspectives?: string[];
    themes?: string[];
    series?: string[];
    engines?: string[];
    expansions?: string[];
    /** The first release on each platform. */
    releases?: { platform: string; date: string }[];
    /** Hours: the story in a hurry, at a normal pace, and everything. */
    timeToBeat?: { hastily?: number; normally?: number; completely?: number };
    // board games
    designers?: string[];
    artists?: string[];
    mechanics?: string[];
    /** The game this expands. */
    expands?: string[];
    /** Place in BoardGameGeek's overall ranking. */
    rank?: number;
    // books and comics
    authors?: string[];
    /** The stories inside a comic. */
    stories?: string[];
    arcs?: string[];
    characters?: string[];
};

export type Episode = {
    number: number;
    name: string;
    overview?: string;
    airDate?: string;
    runtimeMinutes?: number;
    stillUrl?: string;
    /** "finale", "mid_season" and so on, when TMDB marks it. */
    type?: string;
    score?: { value: number; votes: number };
    directors?: string[];
    writers?: string[];
    guests?: Person[];
};

export const titles = pgTable(
    "titles",
    {
        id: id(),
        kind: titleKind("kind").notNull(),
        source: titleSource("source").notNull(),
        /** The id at the source. Text because sources disagree on the type. */
        sourceId: text("source_id").notNull(),
        name: text("name").notNull(),
        year: integer("year"),
        releaseDate: date("release_date"),
        overview: text("overview"),
        posterUrl: text("poster_url"),
        backdropUrl: text("backdrop_url"),
        /** The colours of the poster, read by lib/poster-colors.ts. Empty until then. */
        posterColors: jsonb("poster_colors").$type<PosterColors>(),
        /** How it feels, from the AI server (lib/mood-labels.ts). Empty until then. */
        moods: jsonb("moods").$type<MoodLabels>(),
        /** Genre names, so the three sources can share one field. */
        genres: text("genres").array().notNull().default(sql`'{}'::text[]`),
        /** Film length, episode length, or typical play time. */
        runtimeMinutes: integer("runtime_minutes"),
        details: jsonb("details").$type<TitleDetails>().notNull().default({}),
        /** Empty until the source has been read for the full title page. */
        about: jsonb("about").$type<TitleAbout>(),
        /** When the source was last read. Empty for rows that only hold migrated data. */
        refreshedAt: timestamp("refreshed_at", { withTimezone: true }),
        createdAt: createdAt(),
    },
    (t) => [
        // TMDB reuses numbers between movies and shows, so kind is part of the key.
        uniqueIndex("titles_source_unique").on(t.source, t.kind, t.sourceId),
        index("titles_name_idx").on(t.name),
    ],
);

/**
 * A show's seasons. The season itself comes with the show; its episodes are a
 * separate read at TMDB, made the first time somebody opens the season.
 */
export const seasons = pgTable(
    "seasons",
    {
        titleId: uuid("title_id").notNull().references(() => titles.id, { onDelete: "cascade" }),
        /** Season 0 is "Specials". */
        number: integer("number").notNull(),
        name: text("name").notNull(),
        overview: text("overview"),
        airDate: date("air_date"),
        posterUrl: text("poster_url"),
        episodeCount: integer("episode_count").notNull().default(0),
        episodes: jsonb("episodes").$type<Episode[]>().notNull().default([]),
        /** When the episodes were last read. Empty until the season is opened. */
        episodesReadAt: timestamp("episodes_read_at", { withTimezone: true }),
    },
    (t) => [primaryKey({ columns: [t.titleId, t.number] })],
);

// ---------------------------------------------------------------------------
// What each person thinks
// ---------------------------------------------------------------------------

export const entries = pgTable(
    "entries",
    {
        id: id(),
        userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
        titleId: uuid("title_id").notNull().references(() => titles.id),
        status: entryStatus("status"),
        /** 1 to 10. */
        rating: integer("rating"),
        /** When the rating was last given or changed. Empty for ratings from before this was kept. */
        ratedAt: timestamp("rated_at", { withTimezone: true }),
        ratingVisibility: ratingVisibility("rating_visibility").notNull().default("private"),
        review: text("review"),
        notes: text("notes"),
        tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
        /** The person's own word on how it feels, in place of the AI server's. */
        moods: text("moods").array(),
        isFavorite: boolean("is_favorite").notNull().default(false),
        /** Progress through a show. */
        season: integer("season"),
        episode: integer("episode"),
        startedAt: timestamp("started_at", { withTimezone: true }),
        finishedAt: timestamp("finished_at", { withTimezone: true }),
        timesFinished: integer("times_finished").notNull().default(0),
        addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: updatedAt(),
    },
    (t) => [
        uniqueIndex("entries_user_title_unique").on(t.userId, t.titleId),
        index("entries_user_status_idx").on(t.userId, t.status),
        index("entries_title_idx").on(t.titleId),
    ],
);

// ---------------------------------------------------------------------------
// What the household owns
// ---------------------------------------------------------------------------

export const copies = pgTable(
    "copies",
    {
        id: id(),
        householdId: uuid("household_id").notNull().references(() => households.id, { onDelete: "cascade" }),
        /** Empty until an unmatched scan is identified. */
        titleId: uuid("title_id").references(() => titles.id),
        medium: copyMedium("medium").notNull(),
        format: copyFormat("format").notNull(),
        /** The console a game disc or cartridge is for, one of PLATFORMS_BY_FORMAT in lib/labels.ts. */
        platform: text("platform"),
        /** Shown for a copy that has no title yet, or whose packaging names it differently. */
        label: text("label"),
        edition: text("edition"),
        regionCode: text("region_code"),
        condition: copyCondition("condition"),
        discCount: integer("disc_count"),
        barcode: text("barcode"),
        /** The copy for the box this one came in, so one purchase can hold several films. The box itself is a copy with no title. */
        boxSetId: uuid("box_set_id"),
        purchaseDate: date("purchase_date"),
        purchasePrice: numeric("purchase_price", { precision: 8, scale: 2 }),
        purchaseLocation: text("purchase_location"),
        /** Who has it at the moment, when that is not the household. */
        lentTo: text("lent_to"),
        lentAt: date("lent_at"),
        notes: text("notes"),
        addedBy: uuid("added_by").references(() => users.id, { onDelete: "set null" }),
        addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
        index("copies_household_idx").on(t.householdId),
        index("copies_title_idx").on(t.titleId),
        index("copies_barcode_idx").on(t.barcode),
        index("copies_box_set_idx").on(t.boxSetId),
    ],
);

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/** What a title is about, as the embedding model's numbers (lib/meanings.ts). Derived, so it can be emptied and is filled again. */
export const titleMeanings = pgTable("title_meanings", {
    titleId: uuid("title_id").primaryKey().references(() => titles.id, { onDelete: "cascade" }),
    /** Vectors of different models cannot be compared. */
    model: text("model").notNull(),
    /** A hash of the model and the text it read, to see when either has changed. */
    readAs: text("read_as").notNull(),
    /** 32-bit floats, scaled to length 1. */
    vector: bytea("vector").notNull(),
});

/** Every Lego set there is, from Rebrickable's list (lib/lego-sets.ts). */
export const legoSets = pgTable("lego_sets", {
    /** With its variant, as Rebrickable writes it: "75192-1". */
    setNum: text("set_num").primaryKey(),
    name: text("name").notNull(),
    year: integer("year"),
    /** From the widest down: "Star Wars › Ultimate Collector Series". */
    theme: text("theme"),
    pieces: integer("pieces").notNull().default(0),
    imageUrl: text("image_url"),
    /** When the list was last read with this set in it. */
    readAt: timestamp("read_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Something the household owns that is not a title to watch, play or read: a guitar, an amplifier, a Lego set. */
export const things = pgTable(
    "things",
    {
        id: id(),
        householdId: uuid("household_id").notNull().references(() => households.id, { onDelete: "cascade" }),
        /** What sort of thing it is, in the household's own words. Things are listed under it. */
        category: text("category").notNull(),
        name: text("name").notNull(),
        make: text("make"),
        model: text("model"),
        serial: text("serial"),
        year: integer("year"),
        condition: copyCondition("condition"),
        purchaseDate: date("purchase_date"),
        purchasePrice: numeric("purchase_price", { precision: 10, scale: 2 }),
        purchaseLocation: text("purchase_location"),
        /** Which Lego set it is, when it is one from the list. */
        legoSetNum: text("lego_set_num").references(() => legoSets.setNum),
        /** What it would cost to replace. */
        value: numeric("value", { precision: 10, scale: 2 }),
        lentTo: text("lent_to"),
        lentAt: date("lent_at"),
        notes: text("notes"),
        addedBy: uuid("added_by").references(() => users.id, { onDelete: "set null" }),
        addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: updatedAt(),
    },
    (t) => [index("things_household_idx").on(t.householdId)],
);

/**
 * The household's own photos of its things, such as the cover photographed to
 * add a copy. They live in the database so that a backup holds them and removing
 * the copy removes them. Lists must never select `jpeg`: read it only through
 * `/api/photos/[id]`. Another kind of thing (an instrument, say) would get a
 * column of its own beside `copyId`, which then becomes optional.
 */
export const photos = pgTable(
    "photos",
    {
        id: id(),
        householdId: uuid("household_id").notNull().references(() => households.id, { onDelete: "cascade" }),
        /** A photo is of a copy or of a thing. */
        copyId: uuid("copy_id").references(() => copies.id, { onDelete: "cascade" }),
        thingId: uuid("thing_id").references(() => things.id, { onDelete: "cascade" }),
        jpeg: bytea("jpeg").notNull(),
        takenBy: uuid("taken_by").references(() => users.id, { onDelete: "set null" }),
        createdAt: createdAt(),
    },
    (t) => [index("photos_household_idx").on(t.householdId), index("photos_copy_idx").on(t.copyId), index("photos_thing_idx").on(t.thingId), check("photos_of_one", sql`num_nonnulls(${t.copyId}, ${t.thingId}) = 1`)],
);

/** A deleted row as Postgres writes it in JSON, and the table it came from. */
export type RemovedRow = { table: string; row: Record<string, unknown> };

/** What somebody removed lately, kept for a day so that it can be put back (lib/undo.ts). */
export const removals = pgTable(
    "removals",
    {
        id: id(),
        userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
        /** What to call it: "Dune from your library". */
        name: text("name").notNull(),
        /** In the order to put them back. */
        rows: jsonb("rows").$type<RemovedRow[]>().notNull(),
        removedAt: timestamp("removed_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [index("removals_user_idx").on(t.userId, t.removedAt)],
);

/** A barcode is looked up once; after someone confirms the match, later scans are instant. */
export const barcodes = pgTable("barcodes", {
    code: text("code").primaryKey(),
    /** What the lookup service returned, before cleaning. */
    rawTitle: text("raw_title"),
    format: copyFormat("format"),
    confirmedByCount: integer("confirmed_by_count").notNull().default(0),
    lookedUpAt: timestamp("looked_up_at", { withTimezone: true }).notNull().defaultNow(),
});

/** More than one row per barcode for a box set. */
export const barcodeTitles = pgTable(
    "barcode_titles",
    {
        code: text("code").notNull().references(() => barcodes.code, { onDelete: "cascade" }),
        titleId: uuid("title_id").notNull().references(() => titles.id, { onDelete: "cascade" }),
    },
    (t) => [primaryKey({ columns: [t.code, t.titleId] })],
);

export type PlayParticipant = { userId?: string; guestName?: string; won?: boolean };

export const plays = pgTable(
    "plays",
    {
        id: id(),
        householdId: uuid("household_id").notNull().references(() => households.id, { onDelete: "cascade" }),
        titleId: uuid("title_id").notNull().references(() => titles.id),
        playedAt: timestamp("played_at", { withTimezone: true }).notNull().defaultNow(),
        durationMinutes: integer("duration_minutes"),
        players: jsonb("players").$type<PlayParticipant[]>().notNull().default([]),
        notes: text("notes"),
        loggedBy: uuid("logged_by").references(() => users.id, { onDelete: "set null" }),
        /** The play's id on BoardGameGeek when it was brought in from there, so that it comes in once. */
        bggPlayId: text("bgg_play_id"),
    },
    (t) => [index("plays_household_title_idx").on(t.householdId, t.titleId), uniqueIndex("plays_bgg_unique").on(t.householdId, t.bggPlayId)],
);

/** The words of a game's rulebook, page by page, to answer questions from. The PDF itself is not kept. */
export const rulebooks = pgTable(
    "rulebooks",
    {
        id: id(),
        householdId: uuid("household_id").notNull().references(() => households.id, { onDelete: "cascade" }),
        titleId: uuid("title_id").notNull().references(() => titles.id),
        name: text("name").notNull(),
        /** One text for each page of the PDF, in order. A page of pictures is an empty text. */
        pages: jsonb("pages").$type<string[]>().notNull(),
        addedBy: uuid("added_by").references(() => users.id, { onDelete: "set null" }),
        createdAt: createdAt(),
    },
    (t) => [index("rulebooks_household_title_idx").on(t.householdId, t.titleId)],
);

// ---------------------------------------------------------------------------
// Where things are available
// ---------------------------------------------------------------------------

export const providers = pgTable(
    "providers",
    {
        id: id(),
        source: providerSource("source").notNull(),
        sourceId: text("source_id").notNull(),
        name: text("name").notNull(),
        logoUrl: text("logo_url"),
    },
    (t) => [uniqueIndex("providers_source_unique").on(t.source, t.sourceId)],
);

/** The streaming and game subscriptions a household pays for. */
export const householdServices = pgTable(
    "household_services",
    {
        householdId: uuid("household_id").notNull().references(() => households.id, { onDelete: "cascade" }),
        providerId: uuid("provider_id").notNull().references(() => providers.id, { onDelete: "cascade" }),
        addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [primaryKey({ columns: [t.householdId, t.providerId] })],
);

export const availability = pgTable(
    "availability",
    {
        titleId: uuid("title_id").notNull().references(() => titles.id, { onDelete: "cascade" }),
        region: text("region").notNull(),
        providerId: uuid("provider_id").notNull().references(() => providers.id, { onDelete: "cascade" }),
        type: availabilityType("type").notNull(),
        checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [
        primaryKey({ columns: [t.titleId, t.region, t.providerId, t.type] }),
        index("availability_provider_idx").on(t.providerId, t.region),
    ],
);

/** Written whenever a refresh finds a difference. Alerts read from here. */
export const availabilityEvents = pgTable(
    "availability_events",
    {
        id: id(),
        titleId: uuid("title_id").notNull().references(() => titles.id, { onDelete: "cascade" }),
        region: text("region").notNull(),
        providerId: uuid("provider_id").notNull().references(() => providers.id, { onDelete: "cascade" }),
        type: availabilityType("type").notNull(),
        change: availabilityChange("change").notNull(),
        at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [index("availability_events_at_idx").on(t.at)],
);

export const plexItems = pgTable(
    "plex_items",
    {
        householdId: uuid("household_id").notNull().references(() => households.id, { onDelete: "cascade" }),
        titleId: uuid("title_id").notNull().references(() => titles.id, { onDelete: "cascade" }),
        addedAt: timestamp("added_at", { withTimezone: true }),
    },
    (t) => [primaryKey({ columns: [t.householdId, t.titleId] })],
);

/** Something on the Plex server that could not be matched to a title. */
export type PlexUnmatched = { kind: "movie" | "tv"; name: string; year: number | null };

/** One read of the Plex server. Still going, or cut off, while `finishedAt` is empty. */
export const plexSyncs = pgTable(
    "plex_syncs",
    {
        id: id(),
        startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
        finishedAt: timestamp("finished_at", { withTimezone: true }),
        /** Why it failed, in words for an admin. */
        error: text("error"),
        onPlex: integer("on_plex").notNull().default(0),
        added: integer("added").notNull().default(0),
        removed: integer("removed").notNull().default(0),
        requestsFulfilled: integer("requests_fulfilled").notNull().default(0),
        unmatched: jsonb("unmatched").$type<PlexUnmatched[]>().notNull().default([]),
        /** Films finished and shows moved on by what people watched. Null when that part failed. */
        watched: integer("watched"),
    },
    (t) => [index("plex_syncs_started_idx").on(t.startedAt)],
);

// ---------------------------------------------------------------------------
// Alerts
// ---------------------------------------------------------------------------

/** One browser or phone that asked for alerts. The keys are the browser's own, made for this app. */
export const pushSubscriptions = pgTable(
    "push_subscriptions",
    {
        id: id(),
        userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
        /** Where the browser's maker takes messages for it. */
        endpoint: text("endpoint").notNull(),
        p256dh: text("p256dh").notNull(),
        auth: text("auth").notNull(),
        createdAt: createdAt(),
    },
    (t) => [uniqueIndex("push_subscriptions_endpoint_unique").on(t.endpoint), index("push_subscriptions_user_idx").on(t.userId)],
);

/** What somebody has been told already, so nothing is said twice. */
export const alertsSent = pgTable(
    "alerts_sent",
    {
        userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
        key: text("key").notNull(),
        at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [primaryKey({ columns: [t.userId, t.key] })],
);

/** A request that a title be added to Plex. */
export const requests = pgTable(
    "requests",
    {
        id: id(),
        userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
        titleId: uuid("title_id").notNull().references(() => titles.id),
        status: requestStatus("status").notNull().default("open"),
        createdAt: createdAt(),
        resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    },
    (t) => [index("requests_status_idx").on(t.status)],
);

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------

export const suggestions = pgTable(
    "suggestions",
    {
        id: id(),
        userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
        titleId: uuid("title_id").notNull().references(() => titles.id),
        prompt: text("prompt"),
        reason: text("reason"),
        feedback: suggestionFeedback("feedback").notNull().default("none"),
        createdAt: createdAt(),
        feedbackAt: timestamp("feedback_at", { withTimezone: true }),
    },
    (t) => [index("suggestions_user_idx").on(t.userId, t.createdAt)],
);
