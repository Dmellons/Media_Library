# Deploying

The app runs as `media-library.service` on port 3010 behind nginx.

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
