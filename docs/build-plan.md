# Build plan: the rest of the site

Written 21 December 2026. `docs/plan.md` explains the data model; this says what
is built, what is next, and what each remaining piece is waiting on.

## Round 1: built (branch `claude/project-thread-ogtilq`, not yet deployed)

| Screen | What it does |
|--------|--------------|
| Shell | Header, four tabs (bottom bar on a phone), settings behind the avatar. |
| Tonight (`/`) | Queued titles on the household's services, shelf or Plex; "Just me" or everyone; Up next with a Watched button; changes on your services. |
| Library (`/library`) | Your entries by status, kind, search and sort, with where each one is. |
| Title (`/title/…`) | Status, rating, favourite, note, show progress, where to watch, copies, Plex request, what the rest of the household thinks. |
| Discover (`/discover`) | One search over TMDB and IGDB showing Owned and Streaming on / Included with; add to queue. |
| Shelf (`/shelf`) | The household's copies by section, with a player-count filter for board games. |
| Settings (`/settings`) | The household's services, name and country; sign out. |

Behind them: `lib/catalog.ts` creates and refreshes titles and writes
`availability` and `availability_events`; `lib/gamepass.ts` reads the Game Pass
catalogue; `POST /api/jobs/refresh` is the daily job (see `deploy/README.md`).

Decisions made while building, easy to change:

- An entry's season and episode mean the last episode watched.
- Tonight opens on "Just me"; the household view shows only titles everyone has queued.
- Adding a copy puts the title in the adder's library with no status.
- A title's first read records no "added" changes, so alerts start from real differences.

## Round 2: next

1. **Barcode scanning.** Camera scan (needs a scanning library, since iPhones lack
   the browser's built-in detector), lookup, confirm the match, remember the
   barcode, keep scanning. The old app used UPCitemdb's free trial lookup;
   confirm that is still the source wanted.
2. **Plex sync** into `plex_items`, and an admin view of open requests.
   Needs the Plex server address and token in `.env`.
3. **Board games and plays.** Search and details from BoardGameGeek, a play log,
   game night. Waiting on `BGG_API_TOKEN`.
4. **Suggestions with feedback.** Needs a decision on what generates them.
5. **Steam import** for new games, friends and shared ratings.
6. **The read API for Jarvis**, a security policy header, then cut over.

## Waiting on David

- Which Paramount service the household has: untick "Provider 531" in Settings and pick the right one from the list.
- `CRON_SECRET` in `.env` and the timer line in `deploy/README.md`.
- Whether sign-ups stay open.
