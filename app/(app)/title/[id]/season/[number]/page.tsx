import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { watchedThrough } from "@/app/actions";
import { Poster } from "@/components/poster";
import { Submit } from "@/components/submit";
import { Tint } from "@/components/tint";
import { BUTTON_QUIET, Chip, ChipRow, Empty } from "@/components/ui";
import type { Episode } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { refreshForPage, seasonWithEpisodes } from "@/lib/catalog";
import { actorSearchUrl, dateLabel, hasAired, runtimeLabel } from "@/lib/labels";
import { colorsOf } from "@/lib/palette";
import { withColors } from "@/lib/poster-colors";
import { canTrack, hasWatched } from "@/lib/progress";
import { getTitle, showPosition, titleSeasons } from "@/lib/queries";

type Props = PageProps<"/title/[id]/season/[number]">;

const seasonNumber = (raw: string) => (/^\d{1,4}$/.test(raw) ? Number(raw) : null);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id, number } = await params;
  const title = await getTitle(id);
  return { title: title ? `${title.name}, ${number === "0" ? "specials" : `season ${number}`}` : "Not found" };
}

export default async function SeasonPage({ params }: Props) {
  const user = await requireUser();
  const { id, number: raw } = await params;
  const number = seasonNumber(raw);
  let title = await getTitle(id);
  if (!title || title.kind !== "tv" || number === null) notFound();
  if (await refreshForPage(title)) title = (await getTitle(title.id))!;
  title = await withColors(title);

  const [season, seasons, position] = await Promise.all([seasonWithEpisodes(title, number), titleSeasons(title.id), showPosition(user, title.id)]);
  if (!season) notFound();

  return (
    <Tint color={colorsOf(title).tint}>
    <article className="flex flex-col gap-6">
      <header className="flex flex-col gap-4">
        <Link href={`/title/${title.id}`} className="inline-flex min-h-11 items-center gap-2 self-start text-muted">
          <span aria-hidden="true">‹</span> {title.name}
        </Link>
        <div className="flex gap-4 md:gap-7">
          <Poster name={season.name} url={season.posterUrl ?? title.posterUrl} sizes="(min-width: 768px) 140px, 88px" className="w-[88px] self-start rounded-md md:w-[140px]" priority />
          <div className="min-w-0 flex-1">
            <h1 className="text-4xl leading-none font-black tracking-[-0.04em] md:text-7xl md:tracking-[-0.05em]">{season.name}</h1>
            <p className="mt-1 text-muted">
              {[season.airDate?.slice(0, 4), `${season.episodeCount} episode${season.episodeCount === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}
            </p>
            {season.overview && <p className="mt-3 hidden max-w-prose text-ink-soft md:block">{season.overview}</p>}
          </div>
        </div>
        {season.overview && <p className="text-ink-soft md:hidden">{season.overview}</p>}
      </header>

      {seasons.length > 1 && (
        <ChipRow label="Seasons">
          {seasons.map((s) => (
            <Chip key={s.number} href={`/title/${title.id}/season/${s.number}`} active={s.number === number}>
              {s.number === 0 ? "Specials" : s.number}
            </Chip>
          ))}
        </ChipRow>
      )}

      {season.episodes.length === 0 ? (
        <Empty>{season.episodesReadAt ? "No episodes have been announced yet." : "The episode list could not be read just now. Try again in a minute."}</Empty>
      ) : (
        <ol aria-label="Episodes" className="divide-y divide-line border-t-[3px] border-ink">
          {season.episodes.map((e) => (
            <li key={e.number}>
              <EpisodeRow
                episode={e}
                titleId={title.id}
                season={number}
                watched={hasWatched(position, number, e.number)}
                trackable={canTrack(number, e.number, title.details.seasonEpisodes) && hasAired(e.airDate)}
              />
            </li>
          ))}
        </ol>
      )}
    </article>
    </Tint>
  );
}

const TYPE_LABELS: Record<string, string> = { finale: "Finale", mid_season: "Mid-season finale" };

/** One episode. Closed, it gives nothing away beyond the name; opened, it has the synopsis and who made it. */
function EpisodeRow({ episode: e, titleId, season, watched, trackable }: { episode: Episode; titleId: string; season: number; watched: boolean; trackable: boolean }) {
  const aired = hasAired(e.airDate);
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-3 py-3 [&::-webkit-details-marker]:hidden">
        <span className="w-6 shrink-0 text-center font-bold text-muted">{e.number}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-lg leading-tight font-bold">{e.name}</span>
          <span className="block text-sm text-muted">
            {[e.airDate ? `${aired ? "" : "Airs "}${dateLabel(e.airDate)}` : "No date yet", runtimeLabel(e.runtimeMinutes), e.type && TYPE_LABELS[e.type]].filter(Boolean).join(" · ")}
          </span>
        </span>
        {watched && <span className="text-sm font-semibold text-good">Watched</span>}
        <span aria-hidden="true" className="text-xl text-muted transition-transform group-open:rotate-90">
          ›
        </span>
      </summary>
      <div className="flex flex-col gap-3 pb-5 pl-9">
        {e.stillUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- straight from TMDB, see lib/artwork.ts
          <img src={e.stillUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="aspect-video w-full max-w-[420px] rounded-md bg-raised object-cover" />
        )}
        <p className="max-w-prose text-ink-soft">{e.overview ?? "No synopsis yet."}</p>
        <dl className="flex flex-col gap-1 text-sm">
          <Credit label="Directed by" names={e.directors} />
          <Credit label="Written by" names={e.writers} />
          <Credit label="TMDB score" names={e.score && [`${e.score.value} / 10`]} />
        </dl>
        {e.guests && (
          <div className="text-sm">
            <h3 className="text-muted">Guests</h3>
            <ul className="flex flex-wrap gap-x-5">
              {e.guests.map((g, i) => (
                <li key={i}>
                  <a href={actorSearchUrl(g.name)} target="_blank" rel="noreferrer" title={`Look up ${g.name} on Google`} className="inline-flex min-h-11 items-center gap-1">
                    <span className="underline decoration-line-strong underline-offset-2">{g.name}</span>
                    {g.role && <span className="text-muted">({g.role})</span>}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
        {trackable && (
          <form action={watchedThrough}>
            <input type="hidden" name="titleId" value={titleId} />
            <input type="hidden" name="season" value={season} />
            <input type="hidden" name="episode" value={e.number} />
            <Submit className={BUTTON_QUIET}>{watched ? "Go back to here" : "Watched up to here"}</Submit>
          </form>
        )}
      </div>
    </details>
  );
}

function Credit({ label, names }: { label: string; names?: string[] }) {
  if (!names?.length) return null;
  return (
    <div>
      <dt className="inline text-muted">{label} </dt>
      <dd className="inline">{names.join(", ")}</dd>
    </div>
  );
}
