// The parts of a title's page that come from TMDB, IGDB and BoardGameGeek: cast, seasons,
// screenshots and the table of facts. Each shows only what the source gave.
import Link from "next/link";
import type { Person, TitleAbout, TitleDetails } from "@/db/schema";
import { andList, weightOf } from "@/lib/game-night";
import { actorSearchUrl, dateLabel, hasAired, isReading, playTimeLabel, runtimeLabel, type Kind } from "@/lib/labels";
import { hasWatched, type Position } from "@/lib/progress";
import { Poster } from "./poster";
import { Trailer } from "./trailer";
import { CARD, SectionTitle } from "./ui";

/** Rows that run off the side of a phone screen and are swiped. */
const SWIPE_ROW = "-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:px-0";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function CastRow({ cast, title = "Cast" }: { cast: Person[]; title?: string }) {
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>{title}</SectionTitle>
      <ul tabIndex={0} aria-label={title} className={SWIPE_ROW}>
        {cast.map((person, i) => (
          <li key={i} className="w-24 shrink-0">
            <a href={actorSearchUrl(person.name)} target="_blank" rel="noreferrer" title={`Look up ${person.name} on Google`} className="block">
              <Portrait person={person} />
              <span className="mt-2 block text-[13px] leading-tight font-semibold underline decoration-line-strong underline-offset-2">{person.name}</span>
            </a>
            {person.role && <div className="mt-0.5 line-clamp-2 text-[13px] leading-tight text-muted">{person.role}</div>}
            {person.episodes && <div className="mt-0.5 text-xs text-muted">{plural(person.episodes, "episode")}</div>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Portrait({ person }: { person: Person }) {
  const initials = person.name
    .split(/\s+/)
    .map((word) => word[0])
    .slice(0, 2)
    .join("");
  return (
    <div aria-hidden="true" className="relative flex aspect-[4/5] items-center justify-center overflow-hidden rounded-[10px] bg-raised font-display text-xl font-bold text-muted">
      {person.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- straight from TMDB, see lib/artwork.ts
        <img src={person.photoUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        initials
      )}
    </div>
  );
}

type SeasonRow = { number: number; name: string; airDate: string | null; posterUrl: string | null; episodeCount: number };

export function SeasonList({ titleId, seasons, position }: { titleId: string; seasons: SeasonRow[]; position: Position | null }) {
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>Seasons</SectionTitle>
      <ul className={`${CARD} divide-y divide-line overflow-hidden`}>
        {seasons.map((s) => {
          const watched = position && s.episodeCount > 0 && hasWatched(position, s.number, s.episodeCount);
          return (
            <li key={s.number}>
              <Link href={`/title/${titleId}/season/${s.number}`} className="flex items-center gap-4 px-4 py-3">
                <Poster name={s.name} url={s.posterUrl} sizes="48px" className="w-12" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{s.name}</span>
                  <span className="block text-[13px] text-muted">
                    {[s.airDate?.slice(0, 4), s.episodeCount > 0 && plural(s.episodeCount, "episode"), s.airDate && !hasAired(s.airDate) && `starts ${dateLabel(s.airDate)}`].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {watched && <span className="text-[13px] font-semibold text-good">Watched</span>}
                <span aria-hidden="true" className="text-xl text-muted">
                  ›
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The critics' score. 60 and up is what Rotten Tomatoes calls fresh. */
export function RottenTomatoes({ score, name }: { score: number; name: string }) {
  const fresh = score >= 60;
  return (
    <a
      href={`https://www.rottentomatoes.com/search?${new URLSearchParams({ search: name })}`}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-h-11 items-center gap-2 self-start rounded-lg border border-line-strong px-3"
    >
      <span aria-hidden="true" className={`size-3 rounded-full ${fresh ? "bg-[#fa320a]" : "bg-[#7c9a3b]"}`} />
      <span className="font-display text-lg font-bold">{score}%</span>
      <span className="text-[13px] leading-tight text-muted">
        Rotten Tomatoes<span className="sr-only">, {fresh ? "fresh" : "rotten"}</span>
      </span>
    </a>
  );
}

export function Trailers({ trailers }: { trailers: { name: string; key: string }[] }) {
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>{trailers.length === 1 ? "Trailer" : "Trailers"}</SectionTitle>
      <ul className={SWIPE_ROW}>
        {trailers.map((t) => (
          <li key={t.key} className={`${trailers.length === 1 ? "w-full" : "w-[86%]"} max-w-[420px] shrink-0`}>
            <Trailer name={t.name} videoKey={t.key} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Screenshots({ urls, name }: { urls: string[]; name: string }) {
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>Screenshots</SectionTitle>
      <ul className={SWIPE_ROW}>
        {urls.map((url, i) => (
          <li key={url} className="w-[78%] max-w-[420px] shrink-0">
            <a href={url.replace("/t_screenshot_med/", "/t_1080p/").replace("/t/p/w780/", "/t/p/w1280/")} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-[10px] bg-raised">
              {/* eslint-disable-next-line @next/next/no-img-element -- straight from TMDB or IGDB, see lib/artwork.ts */}
              <img src={url} alt={`${name}, screenshot ${i + 1}`} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="aspect-video w-full object-cover" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "French", "Japan": the browser's and server's own names for ISO codes. */
function nameOf(type: "language" | "region", code: string): string {
  try {
    return new Intl.DisplayNames("en", { type }).of(code) ?? code;
  } catch {
    return code;
  }
}

const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(n);

function timeLine(t: NonNullable<TitleAbout["timeToBeat"]>): string {
  return [t.hastily && `${t.hastily}h rushed`, t.normally && `${t.normally}h at a normal pace`, t.completely && `${t.completely}h for everything`].filter(Boolean).join(", ");
}

type FactsTitle = {
  kind: Kind;
  year: number | null;
  releaseDate: string | null;
  runtimeMinutes: number | null;
  details: TitleDetails;
  about: TitleAbout | null;
};

/** Every remaining fact the source gave, as label and value. */
function facts(title: FactsTitle, region: string): [label: string, value: string | null | undefined][] {
  const a = title.about ?? {};
  const list = (values?: string[], most = 6) => values?.slice(0, most).join(", ");
  const rating = a.score && `${a.score.value} / 10 from ${plural(a.score.votes, "vote")}`.replace(/\d{4,}/, (n) => Number(n).toLocaleString("en-US"));
  const reading = isReading(title.kind);
  const ages = a.ageRatings && (title.kind === "video_game" ? Object.entries(a.ageRatings).map(([board, r]) => `${board} ${r}`).join(", ") : reading ? Object.values(a.ageRatings).join(", ") : a.ageRatings[region]);
  const next = a.nextEpisode;
  const { bestWith, complexity, minAge } = title.details;
  const board = title.kind === "board_game";

  return [
    ...(a.crew ?? []).map(({ job, names }): [string, string] => [job, names.join(", ")]),
    [a.authors?.length === 1 ? "Author" : "Authors", list(a.authors)],
    [a.designers?.length === 1 ? "Designer" : "Designers", list(a.designers)],
    [a.artists?.length === 1 ? "Artist" : "Artists", list(a.artists)],
    [a.developers?.length === 1 ? "Developer" : "Developers", list(a.developers)],
    [a.publishers?.length === 1 ? "Publisher" : "Publishers", list(a.publishers)],
    [a.networks?.length === 1 ? "Network" : "Networks", list(a.networks)],
    [a.studios?.length === 1 ? "Studio" : "Studios", list(a.studios)],
    [title.kind === "tv" ? "First aired" : "Released", dateLabel(title.releaseDate)],
    ["First published", title.kind === "book" && title.year ? String(title.year) : null],
    ["Pages", title.details.pages ? String(title.details.pages) : null],
    ["Last aired", dateLabel(a.lastAired)],
    ["Next episode", next && [`Season ${next.season}, episode ${next.episode}`, next.name, dateLabel(next.airDate)].filter(Boolean).join(" · ")],
    ["Status", title.details.showStatus],
    ["Episodes", title.details.episodes ? String(title.details.episodes) : null],
    [board ? "Play time" : title.kind === "tv" ? "Episode length" : "Length", board ? playTimeLabel(title) : runtimeLabel(title.runtimeMinutes)],
    ["Best with", bestWith?.length ? `${andList(bestWith)} ${bestWith.length === 1 && bestWith[0] === 1 ? "player" : "players"}` : null],
    ["Difficulty", complexity && `${complexity} / 5 (${weightOf(complexity)})`],
    ["Ages", minAge && `${minAge} and up`],
    ["Mechanics", list(a.mechanics, 10)],
    ["Time to finish", a.timeToBeat && timeLine(a.timeToBeat)],
    ["Age rating", ages],
    [board ? "BGG score" : title.kind === "video_game" ? "IGDB score" : "TMDB score", rating],
    ["BGG rank", a.rank && `#${a.rank.toLocaleString("en-US")}`],
    ["Modes", list(a.modes)],
    ["View", list(a.perspectives)],
    ["Themes", list(a.themes)],
    ["Series", a.collection ?? list(a.series, 3)],
    ["Stories", list(a.stories)],
    ["Story arc", list(a.arcs, 3)],
    ["Characters", list(a.characters, 12)],
    ["Expands", list(a.expands)],
    ["Expansions", list(a.expansions, 8)],
    ["Engine", list(a.engines, 3)],
    ["Original title", a.originalName],
    ["Language", a.language && nameOf("language", a.language)],
    [a.countries?.length === 1 ? "Country" : "Countries", a.countries?.map((c) => nameOf("region", c)).join(", ")],
    ["Budget", a.budget && money(a.budget)],
    ["Box office", a.revenue && money(a.revenue)],
  ].filter((row): row is [string, string] => Boolean(row[1]));
}

export function AboutFacts({ title, region }: { title: FactsTitle; region: string }) {
  const rows = facts(title, region);
  const { releases, links } = title.about ?? {};
  if (rows.length === 0 && !links && !releases) return null;
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>Details</SectionTitle>
      <dl className={`${CARD} divide-y divide-line px-4`}>
        {rows.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[7.5rem_1fr] gap-3 py-3 md:grid-cols-[11rem_1fr]">
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
        {releases && releases.length > 1 && (
          <div className="grid grid-cols-[7.5rem_1fr] gap-3 py-3 md:grid-cols-[11rem_1fr]">
            <dt className="text-muted">Platforms</dt>
            <dd>
              <ul className="flex flex-col gap-1">
                {releases.map((r) => (
                  <li key={r.platform}>
                    {r.platform} <span className="text-[13px] whitespace-nowrap text-muted">{dateLabel(r.date)}</span>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
      </dl>
      {links && (
        <ul className="flex flex-wrap gap-x-5">
          {links.map((l) => (
            <li key={l.label}>
              <a href={l.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-ink-soft underline">
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
