# Read API (Jarvis)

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
