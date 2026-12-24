# Read and write API (Jarvis)

A read-only endpoint that lets other services on the home network read one
person's library, to answer things like "what should I watch tonight?".

It gives the same answer, at the same path, as Watchlist's read API, so Jarvis
moves over by changing its address and token. The fields are described in
Watchlist's `docs/jarvis-handover.md`; this page lists what is new or different.

## Moving Jarvis over

1. On the server, put a token in `.env` if `READ_API_TOKEN` is empty, then restart the app:

       READ_API_TOKEN=<output of: openssl rand -hex 32>

2. In Jarvis's settings:

       WATCHLIST_API_URL=http://192.168.0.11:3010
       WATCHLIST_API_TOKEN=<the same token>

   `https://media.davidmellons.com` works as the address too.

3. Check it from the machine Jarvis runs on:

       curl -s -H "Authorization: Bearer $WATCHLIST_API_TOKEN" \
         "$WATCHLIST_API_URL/api/read/watchlist?history=0" | head -c 600

## Request

    GET /api/read/watchlist
    Authorization: Bearer <READ_API_TOKEN>      (or X-Api-Key: <READ_API_TOKEN>)

| Parameter | Default | Meaning |
|-----------|---------|---------|
| `type` | `video` | `video` (films and shows), `movie`, `tv`, `game`, `board_game`, `book`, `comic` or `all` |
| `history` | `1` | `0` leaves out finished and dropped titles |
| `library` | `0` | `1` adds `library`: titles with no status, such as games owned but not planned |
| `user` | the default user | An email, a user id here, or the id from Watchlist |
| `enrich` | `1` | Accepted so old callers keep working; it changes nothing, because runtimes, scores and services are already stored |
| `region` | the household's | Availability is kept for the household's region only, so any other region is refused |

| Code | Meaning |
|------|---------|
| 400 | A bad `type` or `region`, or no user is set up |
| 401 | Missing or wrong token |
| 403 | No such person, or one this token may not read (the same answer for both) |
| 503 | `READ_API_TOKEN` is missing or shorter than 16 characters |

## Whose library

The token is one shared secret, so it reads `READ_API_DEFAULT_USER` only. When
that is empty it is the first address in `ADMIN_EMAILS`. To let `?user=` name
others, list their emails, separated by commas, in `READ_API_ALLOWED_USERS`.

## What differs from Watchlist

Every field Jarvis read before is still there, with the same status words
(`want_to_watch`, `watching`, `on_hold`, `completed`, `dropped`). The differences:

- `queue` holds only titles with a status. One with none counts as `in_library`
  and is listed under `library` when asked for.
- `has_plex`, discs and subscriptions are the household's, not one person's.
- `tmdb_type` and `tmdb_id` are null for everything but films and shows. `source` and
  `source_id` identify every title.

New fields:

| Field | Meaning |
|-------|---------|
| `availability.digital` | Owned digitally: `steam`, `xbox`, `playstation` and so on |
| `last_watched`, `next_episode` | Shows: `{season, episode}`, or null. `next_episode` is null until that episode has aired |
| `path` | The title's page in this app |
| `user.game_subscriptions` | Names such as "PC Game Pass" |
| `counts.library` | Titles with no status |

For a game, `availability.subscribed` and `stream` name the game subscriptions
that include it. Availability is as fresh as the daily refresh, and `tmdb_rating`
is null until a title has been read in full.

The shape of the answer is in `lib/read-api.ts`. Add fields freely; renaming or
removing one breaks Jarvis.

# Writing

    POST /api/write/watchlist
    Authorization: Bearer <WRITE_API_TOKEN>
    Content-Type: application/json

Lets Jarvis put a title in the queue or mark one watched, for the default user
only. It cannot remove anything, rate anything, or move a show back.

It has a token of its own, so that something that may only read stays that way.
Put it in `.env` and restart the app. Until then every request gets 503:

    WRITE_API_TOKEN=<output of: openssl rand -hex 32>

## Queue a title

    {"action": "queue", "title": "Arrival", "type": "movie", "year": 2016}
    {"action": "queue", "source": "tmdb", "source_id": "329865", "type": "movie"}

`type` is `video` (a film or a show, the default), `movie`, `tv`, `game`,
`board_game`, `book` or `comic`. `year` is optional. With `source` and
`source_id`, `type` must name one kind. A title that already has a status keeps
it, and the answer says `unchanged`.

## Mark something watched

    {"action": "watched", "title": "Severance", "season": 2, "episode": 3}
    {"action": "watched", "id": "<an id from the read API>"}

A film is finished. A show moves up to the episode given, or on by one without
`season` and `episode`. Prefer to send them: the same request sent twice then
changes nothing the second time. The title has to be in the library, on the shelf
or on Plex already.

## Answers

    {"result": "queued", "id": "…", "title": "Arrival", "year": 2016, "kind": "movie",
     "path": "/title/…", "watch_status": "want_to_watch", "last_watched": null}

`result` is `queued`, `watched` or `unchanged`. Anything else has an `error`:

| Code | Meaning |
|------|---------|
| 400 | The request is not one of the above, or the show has no such episode |
| 401 | Missing or wrong token |
| 404 | Nothing by that name, or not in the library |
| 409 | Several titles fit. `choices` lists up to five, each with its `title`, `year`, `type`, `source` and `source_id` |
| 502 | The source could not be reached to look a name up |
| 503 | `WRITE_API_TOKEN` is missing, shorter than 16 characters, or the same as `READ_API_TOKEN` |
