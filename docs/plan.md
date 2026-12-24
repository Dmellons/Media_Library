# Media Library: data model and migration plan

Written 18 December 2026, before anything was built. It explains why the data is
shaped as it is; `docs/build-plan.md` says what exists now.

Media Library is a ground-up rebuild of Watchlist. Its job is to track everything
a household watches and plays, show where each title is available right now, and
suggest what to pick next based on each person's taste.

## 1. Decisions (settled 18 December 2026)

| # | Decision | Outcome |
|---|----------|---------|
| 1 | Where the data lives | **Postgres.** Appwrite is dropped entirely. |
| 2 | Sign-in | **Google only**, handled by the app itself. All 10 existing accounts already sign in with Google, so each is matched to its migrated data by email on first sign-in. |
| 3 | Households | David and Colleen share one household. Every other user gets a household of their own. |
| 4 | The 192 Steam games marked "playing" | Migrated as "in library, no status". |
| 5 | Board game source | BoardGameGeek, which needs a registered application and token, and a "Powered by BGG" logo. |
| 6 | Interface | Redesigned for a better flow, not ported screen for screen. |

## 2. Principles

- **A title exists once.** "The Matrix" is one row no matter how many people track it.
- **Things you own belong to the household. Opinions belong to the person.** Discs, board games, subscriptions and Plex are shared; status, rating and progress are not.
- **Owning is separate from intending.** A game in your Steam library is a copy. It only gets a status when you decide to play it.
- **Every row names its owner in a column.** No more inferring ownership from permissions.
- **All access goes through the server.** The browser never talks to the database or holds third-party API keys.

## 3. The model

```mermaid
erDiagram
    HOUSEHOLD ||--o{ USER : has
    HOUSEHOLD ||--o{ HOUSEHOLD_SERVICE : subscribes
    HOUSEHOLD ||--o{ COPY : owns
    HOUSEHOLD ||--o{ PLAY : logs
    USER ||--o{ ENTRY : tracks
    USER ||--o{ SUGGESTION : receives
    USER ||--o{ REQUEST : makes
    TITLE ||--o{ ENTRY : "tracked as"
    TITLE ||--o{ COPY : "owned as"
    TITLE ||--o{ PLAY : "played as"
    TITLE ||--o{ AVAILABILITY : "available on"
    TITLE ||--o{ SUGGESTION : "suggested as"
    PROVIDER ||--o{ AVAILABILITY : offers
    PROVIDER ||--o{ HOUSEHOLD_SERVICE : "subscribed to"
    BARCODE }o--o{ TITLE : "maps to"
```

### People

**household**: `id`, `name`, `region` (default `US`), `has_plex`.

**user**: `id`, `google_id`, `email`, `household_id`, `name`, `avatar_url`,
`role` (`admin` / `member`), `can_request_plex`, `created_at`.

**household_service**: `household_id`, `provider_id`. The streaming and game
subscriptions the household pays for. Replaces the `providers` value in account prefs.

**friendship**: `user_id`, `friend_id`, `status` (`pending` / `accepted`).
Controls who can see ratings shared with friends. One row per pair.

**invite**: `token`, `created_by`, `label`, `expires_at`, `used_at`, `used_by`.
A link that lets one new person sign up. Only admins make them.

### Titles

**title**

| Field | Notes |
|-------|-------|
| `id` | Our own id |
| `kind` | `movie`, `tv`, `video_game`, `board_game`, `book`, `comic` |
| `source`, `source_id` | `tmdb`, `igdb`, `bgg`, `openlibrary` or `metron` plus that service's id. Unique on (`source`, `kind`, `source_id`), because TMDB reuses numbers between movies and shows |
| `name`, `year`, `release_date`, `overview` | |
| `poster_url`, `backdrop_url` | |
| `genres` | Names, not ids, so the sources can share one field |
| `runtime_minutes` | Film length, episode length, or typical play time |
| `details` | JSON for what only one kind has: seasons and episodes, show status, platforms, player counts, complexity, authors, pages |
| `about` | JSON for what only the title's own page shows: cast, crew, studios, publishers, age ratings, screenshots. Kept out of `details` because lists read that for every row |
| `refreshed_at` | When the source was last read |

**season**: `title_id`, `number` (0 is the specials), `name`, `overview`,
`air_date`, `poster_url`, `episode_count`, `episodes` (JSON), `episodes_read_at`.
Seasons arrive with the show; a season's episodes are read the first time
somebody opens it. Progress stays on the entry as the last episode watched.

Books and comics were added this way: a new `kind` and `source`, not a new table.
A book is one title however many editions it has. A single comic is one title per
issue ("Saga #12"); a graphic novel or a volume of manga is a comic from Open Library.
Music would be added the same way.

### What each person thinks

**entry**: one per user and title, unique on (`user_id`, `title_id`).

| Field | Notes |
|-------|-------|
| `status` | `queued`, `in_progress`, `paused`, `finished`, `dropped`, or empty for "in my library, no plans" |
| `rating` | 1 to 10 |
| `review`, `tags`, `is_favorite`, `notes` | |
| `rating_visibility` | `private` or `friends`. Replaces the separate Ratings copy. A first rating takes it from `user.rating_visibility` |
| `rated_at` | When the rating was last given |
| `season`, `episode` | Progress for shows |
| `started_at`, `finished_at`, `times_finished` | |
| `added_at`, `updated_at` | |

This replaces three overlapping fields today (`watched`, `watch_status`,
`play_status`) and the two places a rating can live.

### What the household owns

**copy**: one per owned item.

| Field | Notes |
|-------|-------|
| `household_id`, `title_id` | `title_id` may be empty until an unmatched scan is identified |
| `medium` | `physical` or `digital` |
| `format` | `bluray_4k`, `bluray`, `dvd`, `game_disc`, `board_game`, `steam`, `xbox`, `playstation`, `switch`, and so on |
| `platform` | The console a game disc or cartridge is for: `PS5`, `Switch` |
| `edition`, `region_code`, `condition`, `disc_count` | |
| `barcode` | |
| `box_set_id` | Points at the copy for the box, so one purchase can hold several films |
| `purchase_date`, `purchase_price`, `purchase_location`, `notes` | |
| `added_by`, `added_at` | |

**barcode**: `code`, `raw_title` (what the lookup service returned), `format`,
`confirmed_by_count`, linked to one or more titles. Each barcode is looked up
once; after someone confirms the match, every later scan is instant and free.

**play**: `household_id`, `title_id`, `played_at`, `duration_minutes`,
`players` (user ids and guest names), `logged_by`, `notes`. For board games now;
rewatches could use it later.

### Where things are available

**provider**: `id`, `source` (`tmdb`, `xbox` or `playstation`), `name`, `logo_url`.
Game subscriptions sit here beside the streaming services, one provider per tier:
Game Pass (Console), PC Game Pass, PS Plus Extra, PS Plus Premium. A household
adds the tiers it pays for the same way it adds Netflix.

**availability**: `title_id`, `region`, `provider_id`, `type` (`stream`, `free`,
`ads`, `rent`, `buy`, or `included` for a game that comes with a game subscription), `checked_at`. Refreshed on a schedule for titles someone
has queued, and on demand when a page is opened.

**availability_event**: `title_id`, `region`, `provider_id`, `change` (`added`
or `removed`), `at`. Written whenever a refresh finds a difference. This is what
"just landed on a service you pay for" alerts read.

**plex_item**: `household_id`, `title_id`, `added_at`. Replaces the Plex
Library collection, matched to titles once instead of by id at read time.

**request**: `user_id`, `title_id`, `status` (`open`, `fulfilled`, `declined`),
`created_at`. Replaces the `plex_request` checkbox.

### Games: "do I own it, and where can I play it"

A game's page and its search result show two things side by side:

- **Owned:** the household's copies of it (Steam, a disc, PlayStation).
- **Included with:** Game Pass or PS Plus tiers that currently carry it, with the
  household's own subscriptions highlighted.

Game Pass comes from Microsoft's catalog, as today, refreshed daily for the whole
catalog instead of checked per page. PS Plus has no official feed; the source is
an open question (see the build notes), and until one is chosen the model simply
has no PS Plus rows.

### Suggestions

**suggestion**: `user_id`, `title_id`, `prompt`, `reason`, `created_at`,
`feedback` (`none`, `added`, `seen_it`, `not_interested`, `more_like_this`).
Feedback goes into the next taste profile, and a title marked "not interested"
is never suggested again.

### How the main screens read this

- **Library:** a user's entries joined to titles.
- **Tonight:** entries that are `queued`, for titles that have an availability
  row on one of the household's services, a Plex item, or a copy. For "what can
  *we* watch", the same query across both people.
- **Game night:** board game copies the household owns, filtered by player count
  and play time from `title.details`.
- **Shelf:** the household's copies.

## 4. Migration

### What is there today

Counted on 18 December 2026:

| Collection | Documents | Plan |
|------------|-----------|------|
| Watchlist | 273 (46 movies, 34 shows, 193 games) across 6 owners; one owner has 248 | Migrate |
| Plex Library | 5,000 or more (the count is capped) | Re-sync from Plex instead of copying |
| Ratings | 1 | Fold into the matching entry |
| Physical Media | 0 | Nothing to migrate |
| collections | 0 | Drop |
| `watchlist` (lowercase), `platform`, `content_type`, `lists` | 42, 11, 6, 1 | Left over from an older version. Confirm unused, then leave behind |

There are 10 accounts, of which 6 own anything.

### Problems the migration has to handle

- **23 duplicates:** the same person has the same title more than once. Merge
  them, keeping the most advanced status, any rating and review, and the earliest
  added date.
- **192 of 193 games are "playing".** See decision 3.
- **66 items have no status.** Treat as `queued`, which is how the app shows them now.
- **`watched` is false on every item,** so it carries no information. Ignore it.
- **Games carry `tmdb_id: 0`.** Use `igdb_id` as the source id.
- **Ownership is only in permissions.** Read the owner from the `update("user:…")`
  permission, as the read API does today.
- **Posters and descriptions are per-user copies.** Re-fetch each of the 249
  distinct titles from TMDB or IGDB so title rows are complete and consistent.

### Field mapping

| Today | Becomes |
|-------|---------|
| Document owner (from permissions) | `entry.user_id` |
| `tmdb_type` + `tmdb_id`, or `igdb_id` | `title` (found or created) |
| `watch_status` `want_to_watch` / `watching` / `on_hold` / `completed` / `dropped` | `entry.status` `queued` / `in_progress` / `paused` / `finished` / `dropped` |
| `play_status` `backlog` / `playing` / `completed` / `platinum` | `queued` / `in_progress` / `finished` / `finished` plus a `platinum` tag |
| `rating`, `user_review`, `is_favorite`, `date_watched` | `entry.rating`, `review`, `is_favorite`, `finished_at` |
| `platforms_owned` | One digital `copy` per platform, owned by the household |
| `plex_request: true` (10 items) | A `request` row, `open` |
| Account pref `providers` | `household_service` rows |
| Ratings `is_public: true` | `entry.rating_visibility = friends` |

### Steps

1. **Snapshot.** Export every Appwrite collection to JSON files. The migration
   reads only these files, so it can be re-run and never touches live data.
2. **Dry run.** The script reports what it would create and every item it could
   not map, and writes nothing.
3. **Load** into the new database, in an empty schema.
4. **Verify.** Per user: entries equal old items minus merged duplicates; every
   rating, review and favourite is present; every title has a poster and a source id.
5. **Run both apps side by side.** Watchlist stays live and unchanged. Media
   Library runs on another port from the migrated copy.
6. **Cut over.** Take a final snapshot, re-run the load, point the domain at
   Media Library, and leave Watchlist stopped but intact for a month.

Going back at any point before step 6 costs nothing, since the old app and its
data are never modified.

## 5. Build order

1. **Foundation:** Postgres schema, Google sign-in with a server session, the
   migration dry run (including accounts, exported from Appwrite by email), tests on status and ownership rules.
2. **Parity:** library, title pages, search, availability, ratings, Plex
   requests, and the read API for Jarvis.
3. **Tonight and the shelf:** the Tonight view, copies, barcode scanning with a
   confirm step and batch mode.
4. **Board games:** BoardGameGeek titles, play log, game night view.
5. **Smarter suggestions and alerts:** feedback on suggestions, availability
   alerts, subscription value.
6. **Cut over.**

Each stage ends with something usable, and stages 3 to 5 can be reordered.

## 6. Left out on purpose

- Watchmode (TMDB already supplies provider data).
- Email and password sign-in.
- Admin analytics beyond a user list.
- Custom lists, until there is a clear use for them (the current feature has no data).
- Music. The model allows it; nothing is built.
