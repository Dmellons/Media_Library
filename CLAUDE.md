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
- Sign-ups are by invitation only. `SIGNUPS` in `.env` is no longer read.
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
- New connections from this machine sometimes take over 250 ms, Node's limit per
  address, so `instrumentation.ts` raises it to 5 seconds for the whole app. A
  script run outside the app does not get that.
- GitHub: `Dmellons/Media_Library`, a SHA-256 repository. The remote uses the
  SSH alias `github-dmellons` (see `~/.ssh/config`), which signs in as Dmellons;
  plain `git push` works. The `gh` CLI login is expired.

## Where things stand (24 December 2026)

Read `docs/build-plan.md` for what is built and what is next.

Done:
- Schema (`db/schema.ts`, 18 tables), the Watchlist migration, Google sign-in.
- Round 1 of the site: shell with bottom tab bar, Tonight, Library, title pages,
  Discover, Shelf, Settings, and the daily refresh job. Live since 21 December
  with the real TMDB, Game Pass and the migrated data. A cloud session has none of
  those: it uses invented data (`scripts/dev-seed.ts`) and `scripts/fake-tmdb.mjs`.
- Barcode scanning at `/shelf/scan` (`components/scanner.tsx`, `lib/barcode*.ts`,
  `app/scan-actions.ts`); lookups go to UPCitemdb's free tier. Tested with a fake
  camera and a stand-in lookup (`UPCITEMDB_BASE_URL`), not yet on a real phone.
- Full title pages (`components/about.tsx`, `lib/about.ts`) and a page per season
  at `/title/[id]/season/[number]`. Needs migration `0002_title_about`: run
  `npm run db:migrate` before restarting on this code. Tested against the
  stand-in TMDB and IGDB only.
- Rotten Tomatoes scores come from OMDb (`lib/omdb.ts`) and need `OMDB_API_KEY`;
  without it no score shows. When title pages need new source data, raise
  `ABOUT_VERSION` in `lib/about.ts` so saved titles are read again.
- Pages call `requireUser()` themselves; the layout's check does not protect them.
- Changes go through server actions in `app/actions.ts`; reads are in `lib/queries.ts`.

- A game's title page leads with "Where to play": the household's copies, then
  its game subscriptions. A disc or cartridge records its console
  (`copies.platform`). Needs migration `0003_copy_platform`: run
  `npm run db:migrate` before restarting on this code.
- Suggestions on Discover: "For you" from TMDB and IGDB, and "Ask for something"
  from the household's own AI server (`AI_SERVER_URL`; the box is hidden without
  it). No migration needed. It has answered on the live site.
- Plex sync (`lib/plex-sync.ts`, `/settings/plex`) reads the server named by
  `PLEX_SERVER_BASE_URL` and `PLEX_TOKEN`. Needs migration `0004_plex_syncs`: run
  `npm run db:migrate` before restarting on this code. The real
  server syncs every morning; `scripts/fake-plex.mjs` stands in for it elsewhere.
  A title on Plex lists it first under "Streaming on" (`PLEX_SERVICE` in
  `lib/queries.ts`); TMDB's own "Plex" is shown as "Plex free channels".
  Tonight lists what was added in the last 30 days (`newOnPlex` in `lib/queries.ts`),
  by the date Plex gives, so it is as fresh as the last sync, and a show counts when it
  first arrives, not for each new episode.
- Game import at `/shelf/import` (`components/game-import.tsx`,
  `app/import-actions.ts`, `lib/game-import.ts`, `lib/stores.ts`,
  `lib/game-names.ts`): Steam, PlayStation, a pasted Xbox order history, or a
  list of discs. No migration. Tested against stand-in stores only. The
  PlayStation code a person pastes signs in to their account: never store or log it.
- The read API for Jarvis is `GET /api/read/watchlist` (`lib/read-api.ts`,
  `docs/read-api.md`), in the format of Watchlist's own so Jarvis needs only a
  new address and `READ_API_TOKEN`. No migration. Do not rename or remove its
  fields. Jarvis has used it since
  22 December.
- Getting around on a phone: the tab bar has Search in the middle
  (`components/search.tsx`), which finds the person's own titles as they type
  (`GET /api/find`, `findTitles` in `lib/queries.ts`) and hands anything else to
  Discover. The header stays in view, with a back button on screens that are not
  tabs (`lib/parent.ts`) and a menu behind the avatar for scan, import, settings
  and Plex. No migration. Tested in an emulated iPhone, not yet on a real one.

- Board games (`lib/bgg.ts`, `lib/bgg-parse.ts`): search on Discover, title pages,
  barcode matches (also later, for copies saved with just a name, at
  `/shelf/match/[copyId]`), a play log on the title page, and Game night
  (`/shelf/game-night`, `lib/game-night.ts`). Needs `BGG_API_TOKEN`; no migration.
  BoardGameGeek asks for few requests: they go one at a time and saved games are
  read weekly. Its logo (`components/bgg.tsx`) must stay wherever its data shows.
  `npm run bgg:check` says whether the token works. The token and
  the reading of real answers were checked on web1 on 22 December 2026; the
  screens were tested only against the stand-in (`BGG_BASE_URL`).
- Cover photos on the scan screen (`coverLookup` in `app/scan-actions.ts`,
  `lib/cover.ts`, `lib/cover-lookup.ts`): the AI server at `AI_SERVER_URL` reads
  the title, then the usual search finds it. Hidden without that address. No
  migration. The photo is sent nowhere else, and is
  stored only when the scan is saved (see Photos below). New kinds of title
  are a line in `TYPES` in `lib/cover.ts`. `npm run cover:check -- photo.jpg`
  shows what the model reads.

- Photos of the household's own things (`photos` in `db/schema.ts`,
  `/api/photos/[id]`, `components/copy-photo.tsx`): the cover photo is kept when
  the scan is saved, and shows on the title page and wherever the Shelf has no
  artwork. A barcode scan keeps none. Needs migration `0007_scan_photos`: run
  `npm run db:migrate` before restarting on this code. Only the household can open
  one. Other inventory (David mentioned guitars) is a possible later use, not built.

- Books and comics: books and graphic novels from Open Library (`lib/openlibrary.ts`,
  no key), single comics from Metron (`lib/metron.ts`, needs `METRON_API_TOKEN`).
  Needs migration `0005_books_and_comics`: run `npm run db:migrate` before
  restarting on this code. Open Library allows one request a second and Metron 20
  a minute, so requests wait in line (`lib/polite.ts`). A comic's 12-digit barcode is
  the whole series; only with its five small digits (`lib/barcode-extra.ts`) is it one
  issue, so never remember the 12 digits alone as a title. `npm run reading:check`
  says whether both services answer as expected. Tested against stand-ins and a
  fake camera only: not the real services, a real phone or a real model.
- Security policy header (`proxy.ts`, `lib/content-policy.ts`) on every page. Only
  this site's scripts run, and inline ones only with the page's nonce, so a page
  must render on request, never at build time. Loading anything but images from a
  new site needs a line in `lib/content-policy.ts`. No migration. Tested in
  Chromium with stand-ins, not yet on the live site or a real iPhone. Cloudflare
  adds its Web Analytics script to live pages, so the policy allows that one.

- The dark "shelf" design, chosen by David: heavy Libre Franklin headings, thin
  rules, underlined tabs (`tab`) rather than pills, one dark theme (tokens in
  `app/globals.css`). The Library is a grid of covers. Title and season pages
  take their colour from the poster (`lib/palette.ts`, `components/tint.tsx`), but
  Tonight has a look of its own (`NIGHT` in `lib/palette.ts`, `components/tonight.tsx`):
  a midnight-blue room, the pick on a walnut ledge under a lamp, and only a glow of its
  colour, because David disliked a whole red page there. The server reads it from the smallest
  poster once and saves it (`lib/poster-colors.ts`, `titles.poster_colors`). The
  Shelf stands everything on planks (`components/bookcase.tsx`) with drawn spines
  (`lib/spine.ts`) that wear a slice of the cover, darkened so the title reads on any
  artwork. Its filter (`lib/shelf-filter.ts`, `components/shelf-filter.tsx`) keeps every
  choice in the address; the name field matches as `findWords` does. Pressing a spine pulls it out, and `/shelf?pull=<title id>` does so
  on arrival. Needs migration `0008_poster_colors` and the `sharp` package: run
  `npm ci` and `npm run db:migrate` before restarting on this code. Tested on
  invented data with stand-in posters and services, not real ones, the migrated
  data or a real phone.

- Friends and invitations (`/friends`, `/invite/[token]`, `lib/friends.ts`,
  `app/friend-actions.ts`). Needs migration `0006_friends`: run `npm run db:migrate`
  before restarting on this code. A friend may see shared ratings and nothing
  else: read other people's ratings only through `sharedWith()`. Tested on
  invented data with a stand-in for Google's sign-in, not the real one.

- Shows and air dates (`standing` in `lib/progress.ts`, `upNext` in `lib/queries.ts`):
  an unaired episode has no Watched button, someone up to date with a returning show
  stays "in progress" rather than finished, and a finished show is back on Tonight when
  something airs after the day it was finished. The dates fill in at the first daily
  refresh after deploying.
- Undo (`lib/undo.ts`, `components/undo.tsx`): removing an entry, copy, photo or play
  puts its rows in `removals` for a day, and Undo is offered for ten minutes. Remove
  things only through `removeWithUndo`. Needs migration `0009_removals`: run
  `npm run db:migrate` before restarting on this code.
- `npm run test:db` checks the privacy rules, Undo and Up next against a real Postgres.
  It needs `TEST_DATABASE_URL`, a server where it may create and drop databases of its own.

- A title page shows what is saved and reads its source again behind the page
  (`refreshForPage` in `lib/catalog.ts`); only a title never read before is waited for.
  Every request to an outside service has a time limit: keep it so. The daily job also
  reads video games, 150 a run and each once a week, and its report says when it ran.
- The app can be put on a phone's home screen (`app/manifest.ts`, `public/icons`).
  Loading and error screens are `app/(app)/loading.tsx` and `error.tsx`.
- `.github/workflows/check.yml` runs the type check, lint, both sets of tests and a
  build on every pull request. `npm run typecheck` writes Next's route types first;
  a bare `tsc` in a fresh checkout fails without them.

- The AI server (`lib/ai.ts`; llama.cpp on the home network) does four jobs: suggestions
  in words, cover photos, questions about the library, and mood labels. Give it an
  answer schema (`format`), check what comes back field by field, and never ask it for
  facts the database has. Work nobody waits for passes `background: true`. Settings
  shows admins which model answers. `npm run ask:check` puts known questions to it:
  run it after changing the model or a prompt.
- Ask (`/ask`, `lib/ask.ts`, `lib/ask-library.ts`): the model turns a question into a
  filter, the app does the finding, and the model orders the matches and says why.
- Moods (`lib/moods.ts`, `lib/mood-labels.ts`): after the daily refresh the AI server
  labels every title somebody has, once; the first night does the whole library. A
  person can say otherwise on the title page (`entries.moods`). Tonight filters by them.
  Raise `MOOD_VERSION` to label everything again. Needs migration `0010_moods`: run
  `npm run db:migrate` before restarting on this code.

- What people watch on Plex (`lib/plex-watched.ts`, `plexWatches` in `lib/plex.ts`): an admin
  links each person to a Plex account in Settings > Plex, and each sync moves their own
  library forward from there, never back. The server owner's watched marks are certain;
  for anyone else Plex gives only a play history, which may include a film stopped
  part-way, so that film is only marked as started. `users.plex_watched_to` is how far
  the last look got: linking starts it at now. Needs migration
  `0011_plex_watched_and_alerts`: run `npm run db:migrate` before restarting on this code.
  Tested against the stand-in only (`/become/watching` on `scripts/fake-plex.mjs`).
- Say what happened (`/log`, `lib/happened.ts`, `lib/happened-match.ts`): the model reads the
  sentence, the app finds the titles and works out the episode, and the person checks it
  before `logTitle` or `logPlay` saves it. `npm run ask:check` covers its prompt too.
- Alerts (`lib/alerts.ts`, `lib/alert-text.ts`, `public/sw.js`): sent between 9:00 and 21:00 by the
  server's clock, from a timer in `instrumentation.ts`, once per thing (`alerts_sent`). Off
  until `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` are in `.env` (`npm run alerts:keys`, once). Needs
  `npm ci` for the `web-push` package. An iPhone offers them only once the app is on its Home
  Screen. Only browser makers' addresses may be called: keep `isPushAddress` in front of
  anything a browser sends. Encryption checked against a local stand-in, not a real phone.

- The scan screen: Quick scan adds what is certain (one plain match, a format, not owned)
  and keeps the rest "To check". A box set is a copy with no title and a label, and each
  title in it is a copy with `box_set_id`; the box itself is left off the shelf, and
  `filmsInBox` fills it in from TMDB's collections. A shelf's spines are read from a photo at
  `/shelf/photo` (`lib/shelf-photo.ts`), checked in a list, and the photo is not kept. Needs
  migration `0012_things_and_box_sets`: run `npm run db:migrate` before restarting on this code.
- Details of a copy (price, condition, who has it, photos) are at `/shelf/copy/[copyId]`, and
  the Shelf lists what is lent out.
- Things that are not titles (`/things`, `things` table, `lib/things.ts`): guitars first, but
  the category is free text. The AI server reads make, model and serial number from a photo
  and the person checks them. `/things/print` and `/api/things/csv` are for insurance. A photo
  belongs to a copy or a thing, never both.
- `npm run cover:check -- --shelf photo.jpg` and `-- --thing photo.jpg` show what the real model
  reads. Both prompts have only met the stand-in.
- In a query on one table Drizzle writes columns without the table's name, so a raw subquery
  that points back at the outer table must name it by hand (`photoIds` in `lib/things.ts`).

- Board games from BoardGameGeek at `/shelf/import/board-games` (`lib/bgg-import.ts`): the games
  somebody marked as owned there and their plays, a page at a time. `plays.bgg_play_id` keeps a play
  from coming in twice, and a play already here for the same game and day counts as the same one.
  Needs migration `0013_bgg_import_and_rulebooks`: run `npm run db:migrate` before restarting on this code.
- Rules (`lib/rules.ts`, `lib/rulebooks.ts`, `components/rulebook.tsx`): the browser reads the words
  out of the PDF (`pdfjs-dist`, run `npm ci`) and only those are stored. The model must quote the page, and a quote that
  is not on a page is dropped. A long book is cut to its likeliest pages first.
- "Where were we?" (`lib/recap.ts`): the model gets only descriptions of episodes the person has
  watched, never the show's name, so that it cannot give anything away. Keep it so.
- "Both of us" on Tonight adds films and shows from one person's queue that suit everybody
  (`picksForAll` in `lib/queries.ts`, `suitEveryone` in `lib/taste.ts`), saying whose queue.
- Jarvis can queue a title and mark one watched with `POST /api/write/watchlist` (`lib/write-api.ts`,
  `lib/write-request.ts`, `docs/read-api.md`), for the default user only. Off until `WRITE_API_TOKEN`
  is in `.env`; it must differ from `READ_API_TOKEN`. It never removes anything or moves a show back.
- The site's buttons and Jarvis share `lib/entries.ts` for changes of status and progress.

- Search by meaning in Ask (`lib/meaning.ts`, `lib/meanings.ts`): the filter gains `like` (a title to compare
  with, looked up in the library, then the app, then TMDB) and `about` (a story in words). A second llama-server with
  a small embedding model at `EMBED_SERVER_URL` turns descriptions into vectors, kept in `title_meanings` and
  compared by the app, so Postgres needs no pgvector. Off, and the filter prompt unchanged, without that address;
  setup is in `deploy/README.md`. Titles are read after the daily refresh, and again when the description or the model
  changes. A title with no description is never found this way. Next to `like`, moods only move titles up or down.
  Needs migration `0014_title_meanings`: run `npm run db:migrate` before restarting on this code. Tested with
  a small real model (all-MiniLM-L6-v2) and a stand-in chat model, not yet with EmbeddingGemma or the real AI server.

- Lego (`/lego`, `/lego/add`, `lib/lego.ts`, `lib/lego-sets.ts`): a set is one of the household's things
  (`things.lego_set_num`), not a title, so photos, lending, Undo and the insurance list work as they do for a guitar.
  Rebrickable's free list of every set, no key, is kept in `lego_sets`; it is read at the first lookup, then weekly by the
  daily job, or sooner (once a day at most) for a number it lacks. Say the data is Rebrickable's wherever it shows. A photo's
  number counts only if the name or piece count agrees. The scan screen knows Lego by barcode and cover, so `COVER_PROMPT`
  has a "lego" type. `npm run cover:check -- --lego box.jpg` tries a real box. Needs migration `0015_lego_sets`: run
  `npm run db:migrate` before restarting on this code. Tested with the real list and pictures on
  26 December, but boxes only against the stand-in model, and not on a real phone.

Open items:
- The subscription "Provider 531" is Paramount+, which TMDB no longer lists
  under that id; David picks the right one in Settings.
- PS Plus has no official catalogue feed; the source is undecided (see `docs/plan.md`).
