# Media Library

Melston Media Library.

Tracks everything a household watches and plays, shows where each title is
available right now, and suggests what to pick next. A ground-up rebuild of
Watchlist. The design is in [docs/plan.md](docs/plan.md).

Next.js, Postgres (Drizzle), Google sign-in.

## Setup

1. `cp .env.example .env` and fill it in. (On the server this file already exists.)
2. `sudo bash scripts/setup-postgres.sh` installs PostgreSQL and creates the
   database, using the password in `DATABASE_URL`.
3. `npm run db:migrate` creates the tables.
4. `npm run dev` serves the app on port 3010.

## Commands

| Command | What it does |
|---------|--------------|
| `npm run dev` | Development server on port 3010 |
| `npm test` | Tests |
| `npm run db:generate` | Write a migration after changing `db/schema.ts` |
| `npm run db:migrate` | Apply migrations |
| `npm run export:appwrite` | Snapshot the old Watchlist data into `data/export/` (read-only) |
| `npm run migrate:dry-run` | Report what the migration would create; writes nothing |

## Layout

| Path | Contents |
|------|----------|
| `db/schema.ts` | The data model |
| `db/migrations/` | Generated SQL |
| `migration/` | Watchlist to Media Library mapping, with tests |
| `scripts/` | Setup, export and migration scripts |
| `data/` | Exports. Not committed: contains account emails |
