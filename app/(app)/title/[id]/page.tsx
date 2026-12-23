import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { addCopy, removeCopy, removeEntry, removePlay, requestOnPlex, saveReview, setProgress, setRating, setRatingShared, setStatus, toggleFavorite, watchedNext } from "@/app/actions";
import { AboutFacts, CastRow, RottenTomatoes, Screenshots, SeasonList, Trailers } from "@/components/about";
import { PoweredByBgg } from "@/components/bgg";
import { CopyPhotos } from "@/components/copy-photo";
import { PlayForm } from "@/components/play-log";
import { Poster } from "@/components/poster";
import { Sheet } from "@/components/sheet";
import { Submit } from "@/components/submit";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, FIELD, SectionTitle, ServiceBadges, Tag } from "@/components/ui";
import type { PlayParticipant } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { refreshIfStale, seasonWithEpisodes } from "@/lib/catalog";
import { friendRatings } from "@/lib/friends";
import { andList, weightOf, winners } from "@/lib/game-night";
import { STATUSES, STATUS_LABELS, copyChoices, copyLabel, dateLabel, isReading, metaLine, onServices, runtimeLabel } from "@/lib/labels";
import { showProgress } from "@/lib/progress";
import { firstName, getHousehold, getTitle, hasPsPlus, playsOf, recentGuests, subscriptionServices, titlePage, titleSeasons } from "@/lib/queries";

export async function generateMetadata({ params }: PageProps<"/title/[id]">): Promise<Metadata> {
  const title = await getTitle((await params).id);
  return { title: title?.name ?? "Not found" };
}

const PLAYS_SHOWN = 5;

function PlayRow({ play, nameOf }: { play: Awaited<ReturnType<typeof playsOf>>[number]; nameOf: (p: PlayParticipant) => string }) {
  const day = dateLabel(play.playedAt.toISOString())!;
  return (
    <li className="flex items-start gap-3 py-2">
      <div className="min-w-0 flex-1 py-1">
        <div className="font-medium">
          {day}
          {play.durationMinutes && <span className="text-[13px] font-normal text-muted"> · {runtimeLabel(play.durationMinutes)}</span>}
        </div>
        {play.players.length > 0 && (
          <div className="text-[13px] text-ink-soft">
            {play.players.map((p, i) => (
              <span key={i}>
                {i > 0 && ", "}
                {nameOf(p)}
                {p.won && <span className="font-semibold text-accent"> (won)</span>}
              </span>
            ))}
          </div>
        )}
        {play.notes && <div className="text-[13px] break-words text-muted">{play.notes}</div>}
      </div>
      <form action={removePlay}>
        <input type="hidden" name="playId" value={play.id} />
        <Submit aria-label={`Remove the play on ${day}`} className="min-h-11 px-2 text-[13px] text-muted underline">
          Remove
        </Submit>
      </form>
    </li>
  );
}

export default async function TitlePage({ params }: PageProps<"/title/[id]">) {
  const user = await requireUser();
  let title = await getTitle((await params).id);
  if (!title) notFound();
  // Bring in anything the source has changed since yesterday before showing it.
  if (await refreshIfStale(title)) title = (await getTitle(title.id))!;

  const [{ entry, others, where, request }, household, seasons, psPlus, plays, guests, friends] = await Promise.all([
    titlePage(user, title.id),
    getHousehold(user.householdId),
    title.kind === "tv" ? titleSeasons(title.id) : [],
    title.kind === "video_game" && hasPsPlus(user),
    title.kind === "board_game" ? playsOf(user, title.id) : [],
    title.kind === "board_game" ? recentGuests(user) : [],
    friendRatings(user, title.id),
  ]);
  const about = title.about ?? {};
  const services = subscriptionServices(where);
  const paid = [...new Map(where.services.filter((s) => s.type === "rent" || s.type === "buy").map((s) => [s.name, s])).values()];
  const isBoard = title.kind === "board_game";
  const isGame = title.kind === "video_game" || isBoard;
  const isBook = isReading(title.kind);
  // What the household has decides whether these can be started, so it comes first.
  const ownedFirst = isGame || isBook;
  const progress = title.kind === "tv" && entry ? showProgress(entry, title.details.seasonEpisodes) : null;
  const tracking = title.kind === "tv" && (entry?.status === "in_progress" || entry?.status === "paused");
  const next = tracking ? progress?.next : null;
  const nextEpisode = next && (await seasonWithEpisodes(title, next.season))?.episodes.find((e) => e.number === next.episode);
  const makers = title.kind === "video_game" ? about.developers : isBoard ? about.designers : isBook ? (title.details.authors ?? []).slice(1) : (about.crew?.[0]?.names ?? about.networks);
  const { bestWith, complexity } = title.details;
  const members = household.members.map((m) => ({ id: m.id, name: firstName(m.name) }));
  const playerName = (p: PlayParticipant) => p.guestName ?? members.find((m) => m.id === p.userId)?.name ?? "Someone";
  const wins = winners(plays, playerName);
  const hidden = <input type="hidden" name="titleId" value={title.id} />;

  const included = onServices(title.kind) && (
    <div key="included" className="flex flex-col gap-1.5">
      <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">{isGame ? "Included with" : "Streaming on"}</h3>
      {services.length ? (
        <ServiceBadges services={services} names />
      ) : (
        <p className="text-ink-soft">
          {isGame ? "Not on Game Pass right now." : `Not on a streaming service in ${household.region} right now.`}
        </p>
      )}
      {title.kind === "video_game" && psPlus && <p className="text-[13px] text-muted">PS Plus games can&apos;t be checked yet.</p>}
      {services.length > 0 && !services.some((s) => s.mine) && (
        <p className="text-[13px] text-muted">
          None of these are among{" "}
          <Link href="/settings" className="underline">
            your services
          </Link>
          .
        </p>
      )}
      {paid.length > 0 && <p className="text-[13px] text-muted">Rent or buy: {paid.slice(0, 5).map((s) => s.name).join(", ")}</p>}
    </div>
  );
  const owned = (
    <div key="owned" className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">Owned</h3>
      {where.copies.length === 0 && <p className="text-ink-soft">{isGame ? "No copy recorded." : "Not on your shelf."}</p>}
      {where.copies.length > 0 && (
        <ul className="flex flex-col gap-2">
          {where.copies.map((c) => (
            <li key={c.id} className="flex items-center gap-3">
              <CopyPhotos ids={c.photoIds} of={`the ${copyLabel(c)} copy`} className="size-14" />
              <Tag>{copyLabel(c)}</Tag>
              <span className="min-w-0 flex-1 truncate text-[13px] text-muted">{[isGame && c.medium === "digital" && c.format !== "digital_other" ? "Digital" : null, c.edition].filter(Boolean).join(" · ")}</span>
              <form action={removeCopy}>
                <input type="hidden" name="copyId" value={c.id} />
                <Submit aria-label={`Remove the ${copyLabel(c)} copy`} className="min-h-11 px-2 text-[13px] text-muted underline">
                  Remove
                </Submit>
              </form>
            </li>
          ))}
        </ul>
      )}
      <Sheet label="Add a copy" title={`Add a copy of ${title.name}`} buttonClassName={`${BUTTON_QUIET} self-start`}>
        <form action={addCopy} className="flex flex-col gap-4">
          {hidden}
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-2 text-[13px] text-muted">Format</legend>
            {copyChoices(title.kind).map(({ value, label }, i) => (
              <label key={value} className="inline-flex min-h-11 items-center rounded-full border border-line-strong px-4 has-checked:border-accent has-checked:bg-accent has-checked:text-on-accent">
                <input type="radio" name="format" value={value} defaultChecked={i === 0} className="sr-only" />
                {label}
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1 text-[13px] text-muted">
            Edition (optional)
            <input name="edition" placeholder={isBook ? "Signed, first printing, variant cover…" : "Steelbook, Director's cut…"} className={FIELD} />
          </label>
          <Submit className={BUTTON_PRIMARY}>Add to shelf</Submit>
          <p className="text-[13px] text-muted">Copies belong to {household.name}, so everyone in it sees them.</p>
        </form>
      </Sheet>
    </div>
  );
  // A game leads with where the household owns it; a film or show with where it is streaming.
  const whereSection = (
    <section className="flex flex-col gap-3">
      <SectionTitle>{isGame ? "Where to play" : isBook ? "Your copies" : "Where to watch"}</SectionTitle>
      <div className={`${CARD} flex flex-col gap-4 p-4`}>
        {ownedFirst ? [owned, included] : [included, owned]}

        {!ownedFirst && !where.onPlex && (household.hasPlex || user.canRequestPlex) && (
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">Plex</h3>
            {request?.status === "open" ? (
              <p className="text-ink-soft">Requested. It will show here once it is added.</p>
            ) : user.canRequestPlex ? (
              <form action={requestOnPlex}>
                {hidden}
                <Submit className={BUTTON_QUIET}>Request on Plex</Submit>
              </form>
            ) : (
              <p className="text-ink-soft">Not on Plex.</p>
            )}
          </div>
        )}
      </div>
    </section>
  );

  return (
    <article className="flex flex-col gap-7">
      <header className="flex gap-4 md:gap-7">
        <Poster name={title.name} url={title.posterUrl} fullUrl={title.details.imageUrl} square={isBoard && Boolean(title.posterUrl)} sizes="(min-width: 768px) 200px, 112px" className="w-28 self-start rounded-[10px] md:w-[200px]" showName priority />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <h1 className="font-display text-2xl leading-tight font-bold md:text-[40px]">{title.name}</h1>
          <p className="text-muted">
            {metaLine(title)}
            {about.ageRatings?.[household.region] && (
              <>
                {" · "}
                <span className="whitespace-nowrap">{about.ageRatings[household.region]}</span>
              </>
            )}
          </p>
          {title.genres.length > 0 && <p className="text-[13px] text-ink-soft">{title.genres.slice(0, 4).join(" · ")}</p>}
          {title.kind === "video_game" && title.details.platforms?.length ? (
            <p className="text-[13px] text-muted">{title.details.platforms.slice(0, 6).join(", ")}</p>
          ) : null}
          {isBoard && (bestWith?.length || complexity) ? (
            <p className="text-[13px] text-ink-soft">
              {[bestWith?.length && `Best with ${andList(bestWith)}`, complexity && `${{ light: "Light", medium: "Medium", heavy: "Heavy" }[weightOf(complexity)!]} (${complexity} / 5)`].filter(Boolean).join(" · ")}
            </p>
          ) : null}
          {makers?.length ? <p className="text-[13px] text-muted">{isBook && "with "}{makers.slice(0, 2).join(", ")}</p> : null}
          {typeof about.rottenTomatoes === "number" && <RottenTomatoes score={about.rottenTomatoes} name={title.name} />}
          {about.tagline && <p className="mt-2 hidden text-ink-soft italic md:block">{about.tagline}</p>}
          {title.overview && <p className="mt-2 hidden max-w-prose whitespace-pre-line text-ink-soft md:block">{title.overview}</p>}
        </div>
      </header>

      {ownedFirst && whereSection}

      <section aria-label="Your status" className="flex flex-col gap-3">
        <form action={setStatus} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
          {hidden}
          {STATUSES.map((s) => (
            <Submit
              key={s}
              name="status"
              value={s}
              aria-pressed={entry?.status === s}
              className={`inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 font-medium whitespace-nowrap ${
                entry?.status === s ? "border-accent bg-accent text-on-accent" : "border-line-strong"
              }`}
            >
              {s === "queued" && !entry ? "Add to queue" : STATUS_LABELS[s]}
            </Submit>
          ))}
          {entry?.status && (
            <Submit name="status" value="" className="inline-flex min-h-11 shrink-0 items-center rounded-full px-4 whitespace-nowrap text-muted">
              Clear status
            </Submit>
          )}
        </form>

        <div className="flex flex-wrap gap-2">
          <Sheet label={entry?.rating ? `Your rating: ${entry.rating} / 10` : "Rate it"} title={`Rate ${title.name}`} buttonClassName={BUTTON_QUIET}>
            <form action={setRating} className="grid grid-cols-5 gap-2">
              {hidden}
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <Submit
                  key={n}
                  name="rating"
                  value={n}
                  aria-pressed={entry?.rating === n}
                  className={`min-h-12 rounded-lg border font-display text-lg font-bold ${
                    entry?.rating === n ? "border-accent bg-accent text-on-accent" : "border-line-strong"
                  }`}
                >
                  {n}
                </Submit>
              ))}
              {entry?.rating && (
                <Submit name="rating" value="" className="col-span-5 min-h-11 text-muted">
                  Clear rating
                </Submit>
              )}
            </form>
          </Sheet>
          <form action={toggleFavorite}>
            {hidden}
            <input type="hidden" name="favorite" value={entry?.isFavorite ? "false" : "true"} />
            <Submit aria-pressed={entry?.isFavorite ?? false} className={`${BUTTON_QUIET} ${entry?.isFavorite ? "border-accent text-accent" : ""}`}>
              {entry?.isFavorite ? "★ Favourite" : "☆ Favourite"}
            </Submit>
          </form>
          <Sheet label={entry?.review ? "Edit your note" : "Add a note"} title="Your note" buttonClassName={BUTTON_QUIET}>
            <form action={saveReview} className="flex flex-col gap-3">
              {hidden}
              <label htmlFor="review" className="text-[13px] text-muted">
                What you thought, or anything to remember. Only you see it.
              </label>
              <textarea id="review" name="review" rows={5} defaultValue={entry?.review ?? ""} className={`${FIELD} py-3`} />
              <Submit className={BUTTON_PRIMARY}>Save</Submit>
            </form>
          </Sheet>
        </div>
        {entry?.rating && (
          <form action={setRatingShared} className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
            {hidden}
            <input type="hidden" name="shared" value={String(entry.ratingVisibility !== "friends")} />
            <span>{entry.ratingVisibility === "friends" ? "Your friends can see your rating." : "Your friends can't see your rating."}</span>
            <Submit className="min-h-11 text-ink underline">{entry.ratingVisibility === "friends" ? "Make it private" : "Share it"}</Submit>
          </form>
        )}
        {entry?.review && <p className={`${CARD} max-w-prose px-4 py-3 whitespace-pre-line text-ink-soft`}>{entry.review}</p>}
      </section>

      {tracking && (
        <section className={`${CARD} flex flex-col gap-3 p-4`}>
          <div className="flex items-center gap-4">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">
                {progress?.next
                  ? `Next: season ${progress.next.season}, episode ${progress.next.episode}`
                  : entry?.season
                    ? `Watched up to season ${entry.season}${entry.episode ? `, episode ${entry.episode}` : ""}`
                    : "Not started"}
              </div>
              {nextEpisode && (
                <div className="text-ink-soft">
                  {nextEpisode.name}
                  {nextEpisode.airDate && <span className="text-[13px] text-muted"> · {dateLabel(nextEpisode.airDate)}</span>}
                </div>
              )}
              {progress && (
                <>
                  <div className="text-[13px] text-muted">
                    {progress.watched} of {progress.total} episodes watched
                  </div>
                  <div className="mt-2.5 h-1 rounded-sm bg-[#2e333d]">
                    <div className="h-1 rounded-sm bg-accent" style={{ width: `${Math.round((progress.watched / progress.total) * 100)}%` }} />
                  </div>
                </>
              )}
            </div>
            <form action={watchedNext}>
              {hidden}
              <Submit className={BUTTON_PRIMARY}>Watched</Submit>
            </form>
          </div>
          <Sheet label="Set where you are" title="Where are you up to?" buttonClassName="min-h-11 self-start text-[13px] text-muted underline">
            <form action={setProgress} className="flex flex-col gap-4">
              {hidden}
              <p className="text-[13px] text-muted">The last episode you watched.</p>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-[13px] text-muted">
                  Season
                  <input name="season" type="number" inputMode="numeric" min={1} defaultValue={entry?.season ?? ""} className={FIELD} />
                </label>
                <label className="flex flex-col gap-1 text-[13px] text-muted">
                  Episode
                  <input name="episode" type="number" inputMode="numeric" min={1} defaultValue={entry?.episode ?? ""} className={FIELD} />
                </label>
              </div>
              <Submit className={BUTTON_PRIMARY}>Save</Submit>
            </form>
          </Sheet>
        </section>
      )}

      {isBoard && (
        <section className="flex flex-col gap-3">
          <SectionTitle>Plays</SectionTitle>
          <div className={`${CARD} flex flex-col gap-3 p-4`}>
            <p className="text-ink-soft">
              {plays.length === 0
                ? "Not played yet."
                : `Played ${plays.length} ${plays.length === 1 ? "time" : "times"}.${wins.length ? ` Wins: ${wins.map((w) => `${w.name} ${w.wins}`).join(", ")}.` : ""}`}
            </p>
            {/* The key empties the form once a play has been saved. */}
            <Sheet key={plays.length} label="Log a play" title={`Log a play of ${title.name}`} buttonClassName={`${BUTTON_PRIMARY} self-start`}>
              <PlayForm titleId={title.id} members={members} guests={guests} today={new Date().toLocaleDateString("en-CA")} />
            </Sheet>
            {plays.length > 0 && (
              <ul className="divide-y divide-line border-t border-line">
                {plays.slice(0, PLAYS_SHOWN).map((p) => (
                  <PlayRow key={p.id} play={p} nameOf={playerName} />
                ))}
              </ul>
            )}
            {plays.length > PLAYS_SHOWN && (
              <details>
                <summary className="inline-flex min-h-11 cursor-pointer items-center text-[13px] text-muted underline">Show the other {plays.length - PLAYS_SHOWN}</summary>
                <ul className="divide-y divide-line">
                  {plays.slice(PLAYS_SHOWN).map((p) => (
                    <PlayRow key={p.id} play={p} nameOf={playerName} />
                  ))}
                </ul>
              </details>
            )}
          </div>
        </section>
      )}

      {!ownedFirst && whereSection}

      {friends.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionTitle>What friends gave it</SectionTitle>
          <ul className={`${CARD} divide-y divide-line px-4`}>
            {friends.map((f) => (
              <li key={f.id}>
                <Link href={`/friends/${f.id}`} className="flex min-h-12 items-center justify-between gap-4 py-2">
                  <span className="min-w-0 truncate font-semibold">{f.name}</span>
                  <span className="shrink-0 text-ink-soft">{f.rating} / 10</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(title.overview || about.storyline) && (
        // A wide screen has the synopsis in the header, so there this holds only what is left.
        <section className={`flex flex-col gap-3 ${about.storyline ? "" : "md:hidden"}`}>
          <SectionTitle>About</SectionTitle>
          {about.tagline && <p className="text-ink-soft italic md:hidden">{about.tagline}</p>}
          {title.overview && <p className="whitespace-pre-line text-ink-soft md:hidden">{title.overview}</p>}
          {about.storyline && (
            <details className={`${CARD} max-w-prose px-4`}>
              <summary className="min-h-12 cursor-pointer py-3 font-medium">Storyline (may contain spoilers)</summary>
              <p className="pb-4 whitespace-pre-line text-ink-soft">{about.storyline}</p>
            </details>
          )}
        </section>
      )}

      {about.trailers && <Trailers trailers={about.trailers} />}
      {about.screenshots && <Screenshots urls={about.screenshots} name={title.name} />}
      {seasons.length > 0 && <SeasonList titleId={title.id} seasons={seasons} position={entry} />}
      {about.cast && <CastRow cast={about.cast} />}
      <AboutFacts title={title} region={household.region} />
      {isBoard && title.refreshedAt && <PoweredByBgg href={`https://boardgamegeek.com/boardgame/${title.sourceId}`} />}

      {others.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionTitle>In {household.name}</SectionTitle>
          <ul className={`${CARD} divide-y divide-line px-4`}>
            {others.map((o) => (
              <li key={o.name} className="flex justify-between gap-4 py-3">
                <span className="font-semibold">{firstName(o.name)}</span>
                <span className="text-ink-soft">
                  {STATUS_LABELS[o.status ?? "none"]}
                  {o.rating ? ` · ${o.rating} / 10` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {entry && (
        <form action={removeEntry} className="border-t border-line pt-4">
          {hidden}
          <Submit className="min-h-11 text-[13px] text-muted underline">Remove from my library</Submit>
        </form>
      )}
    </article>
  );
}
