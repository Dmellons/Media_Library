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
- Production will be `deploy/media-library.service` on port 3010, behind nginx
  (`deploy/media.davidmellons.com.nginx`, port 4323), behind
  media.davidmellons.com (Cloudflare in front). Not installed yet.
- `cacheComponents` is on in `next.config.ts`: do not use
  `export const dynamic`, and wrap anything that reads cookies in `<Suspense>`.
- The `gh` CLI login is expired. Push over SSH.

## Where things stand (18 December 2026)

Done:
- Schema (`db/schema.ts`, 17 tables) applied to Postgres.
- Watchlist data exported and loaded: 9 households, 10 users, 249 titles,
  250 entries, 170 copies, 10 Plex requests, 15 subscriptions. Reload with
  `npm run export:appwrite && npm run migrate:load -- --reset`.
- Google sign-in, sessions and sign-out. Tested on the dev server up to the
  redirect to Google and with a test session; a real Google sign-in has not
  been tried yet because the app is not deployed at its domain.
- A placeholder home page showing the signed-in user's library counts.
- A clickable mockup of the four screens David is reviewing:
  https://claude.ai/artifact/32MeSLqx9hBkv8ukGFYLr2

Next, in order:
1. Deploy to media.davidmellons.com so David can try a real sign-in.
2. Title refresh from TMDB and IGDB (fills posters, genres, runtimes) and
   availability sync, including the daily Game Pass catalogue.
3. The real screens, phone-first: Library, then Tonight, Shelf, Discover.
4. Barcode scanning; board games and plays; suggestions with feedback; alerts.
5. The read API for Jarvis, then cut over from Watchlist.

Open items:
- No GitHub repo yet; David needs to create one to push to.
- media.davidmellons.com currently answers 502: its route needs to point at
  this machine, port 3010, the same way watchlist.davidmellons.com reaches port 3000.
- The subscription "Provider 531" is Paramount+; merge it with the other Paramount row.
- PS Plus has no official catalogue feed; the source is undecided (see `docs/plan.md`).
- Sign-ups are open to any Google account (`SIGNUPS=closed` in `.env` makes it
  invite-only). David has not been asked which he wants.
