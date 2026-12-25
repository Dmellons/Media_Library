# Deploying

The app runs as `media-library.service` on port 3010 behind nginx.

## Search by meaning

Ask can find "something like Severance but lighter" once a second, small model runs
beside the chat model. The chat model's server cannot do it (it answers 501 for
embeddings), and `--embeddings` would limit that server to embeddings, so this one
is separate. Postgres needs nothing: the vectors are ordinary rows and the app
compares them itself.

Run it on the AI machine, not web1, which has too little memory to spare. With the
llama.cpp already there:

    llama-server --embd-gemma-default --host 0.0.0.0 --port 8011 --parallel 4 --ctx-size 8192 --n-gpu-layers 0

- The first start downloads EmbeddingGemma (300M, about 0.3 GB) from Hugging Face.
- `--n-gpu-layers 0` keeps its layers off the GPU, so the chat model keeps its memory.
- It has no password, like the chat server: port 8011 should be open to the home network only.
- Make it start with the machine in the same way as the chat server.

Then, on web1:

1. Add `EMBED_SERVER_URL=http://<AI machine>:8011` to `.env`.
2. `npm run db:migrate` (migration `0014_title_meanings`), then build and restart.
3. `npm run ask:check` tries it with invented stories.

The library is read after the next daily refresh, or behind the first question that
asks for something by meaning. Settings shows an admin how much has been read.
Removing `EMBED_SERVER_URL` and restarting turns it off. Another model works too:
everything is read again when the model's name changes. `lib/meaning.ts` holds the wording
each family of models expects, chosen by its name, so keep the family in any `--alias`.

## The daily refresh

`POST /api/jobs/refresh` syncs the Plex library, then refreshes every tracked
title (video games once a week), its availability and the Game Pass catalogue. It needs a secret of 16 characters or more in `.env`:

    CRON_SECRET=<output of: openssl rand -hex 24>

Restart the service after adding it, then add a line to the crontab
(`crontab -e`, no sudo needed) to run it at 5 each morning:

    0 5 * * * . /home/david/media-library/.env && curl -fsS -m 900 -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3010/api/jobs/refresh >> /home/david/media-library-refresh.log 2>&1

Adjust the path to wherever this folder lives. The reply is a short JSON report.
The first run fills in posters, runtimes and availability for the migrated
titles; give it a few minutes.
