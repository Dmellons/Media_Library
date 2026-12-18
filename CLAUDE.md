# Media Library

A ground-up rebuild of David's Watchlist app (`/home/david/watchlist`, live at
watchlist.davidmellons.com). It tracks everything a household watches and plays,
shows where each title is available, and suggests what to pick next. Users are
David, his wife Colleen (same household) and friends.

Read `docs/plan.md` before changing the data model. `AGENTS.md` holds Next.js's
own notes: this Next version differs from older ones, so check
`node_modules/next/dist/docs/` before using an API from memory.

## Decisions David has made

- Postgres for data. Appwrite is dropped entirely.
- Google sign-in only, handled by the app (`lib/auth.ts`). Migrated users are
  matched to their data by email on first sign-in.
- Households own copies, subscriptions and Plex. Each person owns status,
  rating and progress. Owning something is separate from planning to watch it.
- The interface must be VERY mobile friendly. Build phone-first: bottom tab bar,
  44px+ targets, bottom sheets over dialogs, no hover-only actions.
- No shadcn. Own components styled with Tailwind; unstyled primitives are fine
  for accessible behaviour (sheets, menus). Tokens are in `app/globals.css`.
- Game subscriptions (Game Pass, PS Plus tiers) are providers beside the
  streaming services, so a game shows "Owned" and "Included with".
- Board games come from BoardGameGeek (needs `BGG_API_TOKEN`). Barcode scanning
  for Blu-rays and board games is a core use: scan, confirm the match, remember
  the barcode.
- Steam imports marked "playing" were migrated as "in library, no status".
- Only David is an admin (`ADMIN_EMAILS` in `.env`).

## How David likes to work

- Commit, push and deploy only when he asks. He usually says "commit and redeploy".
- Never modify the live Watchlist or its Appwrite data. The migration reads an
  export only.
- Treat emails and other personal details as private: none in committed files
  (they live in `.env` and the ignored `data/` folder) and none sent to outside
  services.
- Report plainly what was tested and what could not be.

## Environment

- This machine: Ubuntu 26.04, Node 22 (`/home/david/.nvm/versions/node/v22.23.0`),
  PostgreSQL 18 on localhost, database `media_library`. No Docker. No sudo for
  Claude: anything needing it is written as a file or command for David to run.
- Dev server: `npm run dev` (port 3010). Port 3000 is the live Watchlist; leave it alone.
- Production is live at https://media.davidmellons.com: Cloudflare, then nginx
  on the `lb` host (192.168.0.2, no access from here), then this machine. The
  app runs as `media-library.service` on port 3010 (`deploy/`).
- Every page is per-user, so `cacheComponents` is off in `next.config.ts` and
  pages render on request. (The home page still has a `<Suspense>` wrapper from
  when it was on; it is harmless.)
- The live service runs from this folder's `.next`. `npm run build` overwrites
  the files it is serving, so build only as part of a deploy, then restart with
  `kill -TERM $(systemctl show media-library -p MainPID --value)` (systemd
  starts it again; `systemctl restart` needs sudo).
- GitHub: `Dmellons/Media_Library`, a SHA-256 repository. The remote uses the
  SSH alias `github-dmellons` (see `~/.ssh/config`), which signs in as Dmellons;
  plain `git push` works. The `gh` CLI login is expired.

## Where things stand (18 December 2026)

Done:
- Schema (`db/schema.ts`, 17 tables) applied to Postgres.
- Watchlist data exported and loaded: 9 households, 10 users, 249 titles,
  250 entries, 170 copies, 10 Plex requests, 15 subscriptions. Reload with
  `npm run export:appwrite && npm run migrate:load -- --reset` (this wipes
  anything added in the new app, so stop doing it once people use it).
- Google sign-in, sessions and sign-out. David has signed in for real on the
  live site and was matched to his migrated library.
- A placeholder home page showing the signed-in user's library counts. That is
  ALL the site does today: David's words were "zero functionality", so working
  screens are the priority.
- `lib/tmdb.ts` (search, details, where-to-watch) and `lib/igdb.ts` (game
  search, details) are written but have never been run. IGDB's filter field is
  `game_type`; the older `category` returns nothing.
- A clickable mockup of the four screens, with a phone layout:
  https://claude.ai/artifact/32MeSLqx9hBkv8ukGFYLr2 . David has not commented
  on it yet. Its colours and type are the tokens in `app/globals.css`.

Next, in order:
1. Title refresh and availability sync from TMDB (posters, genres, runtimes,
   streaming providers per household region), writing `availability` and
   `availability_events`; the daily Game Pass catalogue.
2. App shell with a bottom tab bar: Tonight, Library, Shelf, Discover.
3. Library, then title pages with status, rating and favourite.
4. Discover: search TMDB and IGDB, add to queue, show "Owned" and
   "Streaming on / Included with".
5. Tonight: queued titles available on the household's services, shelf or Plex.
6. Shelf, barcode scanning, board games and plays, suggestions with feedback,
   alerts, Plex sync.
7. The read API for Jarvis, then cut over from Watchlist.

Open items:
- The subscription "Provider 531" is Paramount+; merge it with the other Paramount row.
- PS Plus has no official catalogue feed; the source is undecided (see `docs/plan.md`).
- Sign-ups are open to any Google account (`SIGNUPS=closed` in `.env` makes it
  invite-only). David has not said which he wants.
- `BGG_API_TOKEN` is empty; David has a BoardGameGeek account but no token yet.
- A security policy header (CSP) like Watchlist's has not been added here.
