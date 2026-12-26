# Build plan: the rest of the site

Written 21 December 2026. `docs/plan.md` explains the data model; this says what
is built, what is next, and what each remaining piece is waiting on.

## Round 1: built (live since 21 December 2026)

| Screen | What it does |
|--------|--------------|
| Shell | Header and four tabs. On a phone the tabs are a bottom bar with Search in the middle, the header has a back button, and the avatar opens a menu: scan, import, settings, Plex, sign out. |
| Tonight (`/`) | Queued titles on the household's services, shelf or Plex; "Just me" or everyone; Up next with a Watched button; what is new to Plex in the last month; changes on your services. |
| Library (`/library`) | Your entries by status, kind, search and sort, with where each one is. |
| Title (`/title/…`) | Status, rating, favourite, note, show progress, where to watch, copies, Plex request, what the rest of the household thinks. A game shows where the household owns it first, above the status. |
| Title, the rest | Rotten Tomatoes score by the name (films, some shows), trailers that play in place, screenshots, seasons, cast (each opens a Google search), and a table of details: studio, network, developer, publisher, dates, age rating, scores, time to finish. |
| Season (`/title/…/season/…`) | Every episode with its date and length; open one for the still, synopsis, director, writers, guests and "Watched up to here". |
| Discover (`/discover`) | One search over TMDB and IGDB showing Owned and Streaming on / Included with; add to queue. Below it, suggestions: a "For you" list, and a box to ask the household's AI server for something. |
| Shelf (`/shelf`) | The household's copies by section, standing on planks or A to Z, with a filter by name, format, genre and status, and by player count for board games. |
| Friends (`/friends`) | Requests, friends and their latest ratings, who sees yours, and invitations (admins). In the menu behind the avatar on a phone. |
| Settings (`/settings`) | The household's services, name and country; sign out. Admins also get Plex (`/settings/plex`). |

Behind them: `lib/catalog.ts` creates and refreshes titles and writes
`availability` and `availability_events`; `lib/gamepass.ts` reads the Game Pass
catalogue; `POST /api/jobs/refresh` is the daily job (see `deploy/README.md`).

Decisions made while building, easy to change:

- An entry's season and episode mean the last episode watched.
- Tonight opens on "Just me"; the household view shows only titles everyone has queued.
- Adding a copy puts the title in the adder's library with no status.
- A title's first read records no "added" changes, so alerts start from real differences.

- A title read before the full page existed is read again the first time it is opened.
- Episodes are read a season at a time, when the season (or the next episode in it) is shown, and at most once a day.

## Round 2

1. **Barcode scanning: built** (`/shelf/scan`). The camera reads EAN and UPC
   codes with ZXing (iPhones lack the browser's own detector); typing the digits
   works too. A new code is looked up once at UPCitemdb's free tier (100 a day,
   no key), its product name is cleaned into a search and a format guess, and
   the person confirms the title and format. The pairing is kept, so a code
   scanned again is matched instantly with no outside call. Board games are looked
   up at BoardGameGeek, with the shop's wording taken off the name. A scan with
   no match is saved with just a name, and tapping it on the Shelf finds its
   title later. Still to do: box sets (one code, several films).
   A photo of the cover works too, where `AI_SERVER_URL` is set to a model that
   reads images (`lib/cover.ts`, `lib/cover-lookup.ts`). The model reads the
   title, format and console, the title is searched for like any other, and the
   person confirms. The photo goes only to the household's AI server and is kept
   with the copy if the scan is saved (`photos` in `db/schema.ts`). A barcode nobody knows offers its cover instead, and the two are saved
   together. Still to do: several covers in one photo.
2. **Plex sync: built** (`lib/plex*.ts`, Settings > Plex for admins). The daily
   job or "Sync now" reads every film and show library on the server, matches
   items by TMDB id (or IMDb / TheTVDB id through TMDB), and makes `plex_items`
   match for each household marked `has_plex`. Open requests close when their
   title arrives. A failed or empty read changes nothing. Titles only on Plex
   are saved with a name and year; the daily job fills them in after the ones
   people track. Still to do: watched state from Plex, and a link that opens a
   title in Plex.
3. **Board games and plays: built** (`lib/bgg.ts`). Discover searches
   BoardGameGeek beside the rest, with chips to search one kind alone. A title
   page shows how many a game is best with, difficulty, designers, mechanics and
   expansions, and holds the play log: who played, who won, when, how long.
   Game night (`/shelf/game-night`) lists the household's games that suit the
   players, time and difficulty, best fit first, then the longest unplayed, and
   can pick one. Expansions are on the shelf but not in Game night. Still to do:
   importing a BoardGameGeek collection and its plays, and statistics.
4. **Suggestions with feedback: built**, on Discover (`lib/suggest.ts`,
   `lib/taste.ts`). "For you" starts from the titles a person rates highest,
   favourites, finishes or queues, asks TMDB and IGDB what is similar, and ranks
   the answers by how many of those titles they are near, by genre and score, and
   by whether the household can start them now. A batch is up to 18, lasts a
   week, and does not repeat a title for 30 days. "Ask for something" sends the
   request and the person's taste to `AI_SERVER_URL`, a model on the home
   network; every answer is looked up at TMDB or IGDB and dropped if it does not
   exist. "Not for me" hides a title for good (with an undo), "Seen it" files it as
   finished with a rating, and "More like this" steers the next batch. Still to
   do: board games, and suggestions for two people together.
5. **Game import: built** (`/shelf/import`, from the Shelf). Steam reads the
   account's games and matches them by Steam's own ids; it needs
   `STEAM_API_KEY` and a public "Game details" setting. PlayStation reads PS4
   and PS5 purchases with a sign-in code the person pastes each time, through
   requests Sony does not document; games claimed with PS Plus are shown apart
   and left unticked. Xbox takes a pasted order history, because Microsoft
   gives an app no way to tell purchases from Game Pass. Discs and cartridges
   take a pasted list with a console. A game is ticked only when one IGDB game
   has its name; the rest wait for a person to choose. Running an import again
   adds only what is new. Tried only against `scripts/fake-tmdb.mjs`, not yet
   against the real stores.
6. **Friends and shared ratings: built** (`/friends`, `lib/friends.ts`). Friends
   see the ratings a person shares and nothing else, on the title page, on the
   friend's own page and in a list of the latest. Ratings are private until
   shared: all at once on Friends, which also covers later ones, or one at a time
   on the title page. People with an account are added by email and must accept.
   Friendship is between two people, not two households. Sign-ups are by
   invitation: an admin makes a link on Friends that works once, for 14 days, and
   makes the two friends. Existing accounts are unaffected. Still to do: friends'
   ratings in the suggestions, and inviting somebody into your own household.
7. **The read API for Jarvis: built** (`GET /api/read/watchlist`, `docs/read-api.md`).
   It answers in the format of Watchlist's read API, so Jarvis needs only a new
   address and token. The security policy header is built too (`proxy.ts`).
   Still to do: cut over.

8. **Books and comics: built** (`lib/openlibrary.ts`, `lib/metron.ts`). They are on
   Discover, the Shelf, the Library and title pages like everything else, and
   scan by barcode or cover. An ISBN is looked up at Open Library. A comic's
   barcode names only the series; the five small digits beside it name the issue,
   so the scanner reads those itself (`lib/barcode-extra.ts`) and asks for them
   when it cannot. Still to do: progress by page, a series as one group, and
   books in the suggestions.

9. **Search by meaning: built** (`lib/meaning.ts`, `lib/meanings.ts`), in Ask:
   "something like Severance but lighter", "a story about somebody starting over".
   Off until a small embedding model runs beside the chat model and
   `EMBED_SERVER_URL` points to it (`deploy/README.md`). The database needs no
   extension. Still to do: "more like this" on a title page.

10. **Lego: built** (`/lego`, `lib/lego-sets.ts`). A set is found by its number, its
   name, a photo of its box or its barcode, in Rebrickable's list of every set, which
   the app keeps a copy of. Sets are things (`things`), not titles, so they stay out
   of Tonight, the Library and Ask. Still to do: whether a set is built, and minifigures.

## Waiting on David

The review of 24 December 2026 set out six stages of further work; David asked for all of them.

- Which Paramount service the household has: untick "Provider 531" in Settings and pick the right one from the list.
