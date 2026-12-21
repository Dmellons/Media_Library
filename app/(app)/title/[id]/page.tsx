import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { addCopy, removeCopy, removeEntry, requestOnPlex, saveReview, setProgress, setRating, setStatus, toggleFavorite, watchedNext } from "@/app/actions";
import { Poster } from "@/components/poster";
import { Sheet } from "@/components/sheet";
import { Submit } from "@/components/submit";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, FIELD, SectionTitle, ServiceBadges, Tag } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { refreshIfStale } from "@/lib/catalog";
import { FORMATS_BY_KIND, FORMAT_LABELS, STATUSES, STATUS_LABELS, metaLine } from "@/lib/labels";
import { showProgress } from "@/lib/progress";
import { firstName, getHousehold, getTitle, subscriptionServices, titlePage } from "@/lib/queries";

export async function generateMetadata({ params }: PageProps<"/title/[id]">): Promise<Metadata> {
  const title = await getTitle((await params).id);
  return { title: title?.name ?? "Not found" };
}

export default async function TitlePage({ params }: PageProps<"/title/[id]">) {
  const user = await requireUser();
  let title = await getTitle((await params).id);
  if (!title) notFound();
  // Bring in anything the source has changed since yesterday before showing it.
  if (await refreshIfStale(title)) title = (await getTitle(title.id))!;

  const [{ entry, others, where, request }, household] = await Promise.all([titlePage(user, title.id), getHousehold(user.householdId)]);
  const services = subscriptionServices(where);
  const paid = [...new Map(where.services.filter((s) => s.type === "rent" || s.type === "buy").map((s) => [s.name, s])).values()];
  const isGame = title.kind === "video_game" || title.kind === "board_game";
  const progress = title.kind === "tv" && entry ? showProgress(entry, title.details.seasonEpisodes) : null;
  const tracking = title.kind === "tv" && (entry?.status === "in_progress" || entry?.status === "paused");
  const hidden = <input type="hidden" name="titleId" value={title.id} />;

  return (
    <article className="flex flex-col gap-7">
      <header className="flex gap-4 md:gap-7">
        <Poster name={title.name} url={title.posterUrl} sizes="(min-width: 768px) 200px, 112px" className="w-28 self-start rounded-[10px] md:w-[200px]" showName priority />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <h1 className="font-display text-2xl leading-tight font-bold md:text-[40px]">{title.name}</h1>
          <p className="text-muted">{metaLine(title)}</p>
          {title.genres.length > 0 && <p className="text-[13px] text-ink-soft">{title.genres.slice(0, 4).join(" · ")}</p>}
          {title.kind === "video_game" && title.details.platforms?.length ? (
            <p className="text-[13px] text-muted">{title.details.platforms.slice(0, 6).join(", ")}</p>
          ) : null}
          {title.overview && <p className="mt-2 hidden max-w-prose text-ink-soft md:block">{title.overview}</p>}
        </div>
      </header>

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

      <section className="flex flex-col gap-3">
        <SectionTitle>{isGame ? "Where to play" : "Where to watch"}</SectionTitle>
        <div className={`${CARD} flex flex-col gap-4 p-4`}>
          {title.kind !== "board_game" && (
            <div className="flex flex-col gap-1.5">
              <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">{isGame ? "Included with" : "Streaming on"}</h3>
              {services.length ? (
                <ServiceBadges services={services} names />
              ) : (
                <p className="text-ink-soft">
                  {isGame ? "Not on Game Pass right now." : `Not on a streaming service in ${household.region} right now.`}
                </p>
              )}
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
          )}

          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">Owned</h3>
            {where.copies.length === 0 && <p className="text-ink-soft">Not on your shelf.</p>}
            {where.copies.length > 0 && (
              <ul className="flex flex-col gap-2">
                {where.copies.map((c) => (
                  <li key={c.id} className="flex items-center gap-3">
                    <Tag>{FORMAT_LABELS[c.format] ?? c.format}</Tag>
                    <span className="min-w-0 flex-1 truncate text-[13px] text-muted">{c.edition}</span>
                    <form action={removeCopy}>
                      <input type="hidden" name="copyId" value={c.id} />
                      <Submit aria-label={`Remove the ${FORMAT_LABELS[c.format] ?? c.format} copy`} className="min-h-11 px-2 text-[13px] text-muted underline">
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
                  {FORMATS_BY_KIND[title.kind].map((f, i) => (
                    <label key={f} className="inline-flex min-h-11 items-center rounded-full border border-line-strong px-4 has-checked:border-accent has-checked:bg-accent has-checked:text-on-accent">
                      <input type="radio" name="format" value={f} defaultChecked={i === 0} className="sr-only" />
                      {FORMAT_LABELS[f]}
                    </label>
                  ))}
                </fieldset>
                <label className="flex flex-col gap-1 text-[13px] text-muted">
                  Edition (optional)
                  <input name="edition" placeholder="Steelbook, Director's cut…" className={FIELD} />
                </label>
                <Submit className={BUTTON_PRIMARY}>Add to shelf</Submit>
                <p className="text-[13px] text-muted">Copies belong to {household.name}, so everyone in it sees them.</p>
              </form>
            </Sheet>
          </div>

          {!isGame && (household.hasPlex || where.onPlex || user.canRequestPlex) && (
            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">Plex</h3>
              {where.onPlex ? (
                <div>
                  <Tag tone="plex">On Plex</Tag>
                </div>
              ) : request?.status === "open" ? (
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

      {title.overview && (
        <section className="flex flex-col gap-3 md:hidden">
          <SectionTitle>About</SectionTitle>
          <p className="text-ink-soft">{title.overview}</p>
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
