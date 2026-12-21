import Link from "next/link";
import { watchedNext } from "@/app/actions";
import { Poster } from "@/components/poster";
import { ServiceLogo } from "@/components/service-logo";
import { Submit } from "@/components/submit";
import { BUTTON_QUIET, CARD, Chip, ChipRow, Empty, PageTitle, SectionTitle, Tag } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { FORMAT_LABELS, metaLine } from "@/lib/labels";
import { firstName, getHousehold, serviceChanges, subscriptionServices, tonightPicks, upNext, type Where } from "@/lib/queries";

/** The one place a pick is best started from: a disc on the shelf, then Plex, then a service. */
function WhereTag({ where }: { where: Where }) {
  const physical = where.copies.find((c) => c.medium === "physical");
  if (physical) return <Tag>On your shelf · {FORMAT_LABELS[physical.format] ?? physical.format}</Tag>;
  const mine = subscriptionServices(where).find((s) => s.mine);
  if (where.onPlex) return <Tag tone="plex">Plex</Tag>;
  if (mine)
    return (
      <span className="inline-flex items-center gap-2 text-[13px] font-semibold">
        <ServiceLogo name={mine.name} logoUrl={mine.logoUrl} size={24} />
        {mine.name}
      </span>
    );
  const digital = where.copies[0];
  return digital ? <Tag>Owned on {FORMAT_LABELS[digital.format] ?? digital.format}</Tag> : null;
}

const DAY = 24 * 60 * 60 * 1000;
function ago(at: Date): string {
  const days = Math.floor((Date.now() - at.getTime()) / DAY);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

export default async function Tonight({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const household = await getHousehold(user.householdId);
  const shared = household.members.length > 1;
  const together = shared && (await searchParams).who === "us";

  const [{ picks, queued }, next, changes] = await Promise.all([tonightPicks(user, together), upNext(user), serviceChanges(user)]);

  return (
    <div className="flex flex-col gap-9">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <PageTitle sub="From your queue, available right now on something you already have.">Tonight</PageTitle>
        {shared && (
          <ChipRow label="Who is watching">
            <Chip href="/" active={!together}>
              Just me
            </Chip>
            <Chip href="/?who=us" active={together}>
              {household.members.map((m) => firstName(m.name)).join(" + ")}
            </Chip>
          </ChipRow>
        )}
      </div>

      {picks.length === 0 ? (
        <Empty>
          {queued === 0 ? (
            together ? (
              <>Nothing is in everyone&apos;s queue yet. Queue the same title and it shows up here.</>
            ) : (
              <>
                Your queue is empty.{" "}
                <Link href="/discover" className="text-accent underline">
                  Find something to add
                </Link>
              </>
            )
          ) : (
            <>
              None of the {queued} queued {queued === 1 ? "title is" : "titles are"} on your services, shelf or Plex right now.{" "}
              <Link href="/settings" className="text-accent underline">
                Check your services
              </Link>{" "}
              or{" "}
              <Link href="/library?scope=queued" className="text-accent underline">
                see the queue
              </Link>
              .
            </>
          )}
        </Empty>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {picks.map((t, i) => (
            <li key={t.id}>
              <Link href={`/title/${t.id}`} className="flex flex-col gap-2">
                <Poster name={t.name} url={t.posterUrl} sizes="(min-width: 1024px) 210px, (min-width: 640px) 30vw, 45vw" className="w-full rounded-[10px]" showName priority={i < 4} />
                <div className="leading-snug font-semibold">{t.name}</div>
                <div className="text-[13px] text-muted">{metaLine(t)}</div>
                <div>
                  <WhereTag where={t.where} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-8 md:grid-cols-2">
        <section className="flex flex-col gap-3">
          <SectionTitle>Up next</SectionTitle>
          {next.length === 0 && <p className="text-muted">Nothing in progress. Start something and it stays here until you finish it.</p>}
          <ul className="flex flex-col gap-3">
            {next.map((u) => {
              const service = subscriptionServices(u.where).find((s) => s.mine)?.name ?? (u.where.onPlex ? "Plex" : null);
              const line =
                u.kind !== "tv"
                  ? "In progress"
                  : u.progress?.next
                    ? `Season ${u.progress.next.season}, episode ${u.progress.next.episode}`
                    : u.season
                      ? `Watched up to season ${u.season}${u.episode ? `, episode ${u.episode}` : ""}`
                      : "Not started";
              return (
                <li key={u.id} className={`${CARD} flex items-center gap-3 px-3 py-3 md:px-4`}>
                  <Link href={`/title/${u.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                    <Poster name={u.name} url={u.posterUrl} sizes="40px" className="w-10" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{u.name}</div>
                      <div className="truncate text-[13px] text-muted">{[line, service].filter(Boolean).join(" · ")}</div>
                      {u.progress && (
                        <div role="img" aria-label={`${u.progress.watched} of ${u.progress.total} episodes watched`} className="mt-2.5 h-1 rounded-sm bg-[#2e333d]">
                          <div className="h-1 rounded-sm bg-accent" style={{ width: `${Math.round((u.progress.watched / u.progress.total) * 100)}%` }} />
                        </div>
                      )}
                    </div>
                  </Link>
                  {u.kind === "tv" && (
                    <form action={watchedNext}>
                      <input type="hidden" name="titleId" value={u.id} />
                      <Submit aria-label={`Watched the next episode of ${u.name}`} className={BUTTON_QUIET}>
                        Watched
                      </Submit>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="flex flex-col gap-3">
          <SectionTitle>Changes on your services</SectionTitle>
          {changes.length === 0 && <p className="text-muted">Nothing in your library has arrived on or left your services in the last month.</p>}
          <ul className="flex flex-col gap-3">
            {changes.map((c) => (
              <li key={`${c.titleId}${c.provider}${c.at.getTime()}`}>
                <Link href={`/title/${c.titleId}`} className={`${CARD} flex gap-3 px-4 py-3.5`}>
                  <span className={`w-[76px] shrink-0 pt-0.5 text-xs font-semibold tracking-wider uppercase ${c.change === "added" ? "text-good" : "text-accent"}`}>
                    {c.change === "added" ? "Added" : "Left"}
                  </span>
                  <span>
                    <span className="font-semibold">{c.name}</span>{" "}
                    <span className="text-muted">
                      {c.change === "added" ? `is now on ${c.provider}` : `left ${c.provider}`}, {ago(c.at)}.
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
