import Link from "next/link";
import { setStatus, watchedNext } from "@/app/actions";
import { AskBox } from "@/components/ask-box";
import { Poster } from "@/components/poster";
import { Submit } from "@/components/submit";
import { Themed } from "@/components/tint";
import { TonightPicks } from "@/components/tonight";
import { BUTTON_QUIET, Chip, ChipRow, Empty, PageTitle, SectionTitle } from "@/components/ui";
import { aiConfigured } from "@/lib/ai";
import { requireUser } from "@/lib/auth";
import { readDetailsLater } from "@/lib/catalog";
import { KIND_LABELS, dateLabel } from "@/lib/labels";
import { isMood, MOOD_KEYS, MOODS } from "@/lib/moods";
import { NIGHT, colorsOf } from "@/lib/palette";
import { readColorsLater, withColors } from "@/lib/poster-colors";
import { getHousehold, newOnPlex, picksForAll, serviceChanges, subscriptionServices, tonightPicks, upNext, type TonightPick } from "@/lib/queries";
import { SLOTS, lengthLine, slotOf, startFrom } from "@/lib/tonight";

const DAY = 24 * 60 * 60 * 1000;
function ago(at: Date): string {
  const days = Math.floor((Date.now() - at.getTime()) / DAY);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

export default async function Tonight({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const household = await getHousehold(user.householdId);
  const shared = household.members.length > 1;
  const params = await searchParams;
  const together = shared && params.who === "us";
  const mood = isMood(params.mood) || params.mood === "easy" ? params.mood : null;

  const [{ picks: agreed, queued }, others, next, changes, arrivals] = await Promise.all([
    tonightPicks(user, together),
    together ? picksForAll(user) : [],
    upNext(user),
    serviceChanges(user),
    household.hasPlex ? newOnPlex(user) : [],
  ]);
  // What everybody has queued comes first, then what one of them has and the others should like.
  const ready: (TonightPick & { queuedBy?: string })[] = [...agreed, ...others];
  readDetailsLater(arrivals);

  const feels = (t: (typeof ready)[number], m: string) => (m === "easy" ? t.easy : t.moods.some((x) => x === m));
  const moods = [...MOOD_KEYS.map((key) => ({ key: key as string, name: MOODS[key] as string })), { key: "easy", name: "Half watching" }].filter((m) => ready.some((t) => feels(t, m.key)));
  const picks = mood && moods.some((m) => m.key === mood) ? ready.filter((t) => feels(t, mood)) : ready;
  const href = (who: boolean, m: string | null) => {
    const query = new URLSearchParams({ ...(who && { who: "us" }), ...(m && { mood: m }) }).toString();
    return query ? `/?${query}` : "/";
  };

  // The evening opens on something to watch, when there is anything.
  const first = picks.find((t) => t.kind === "movie" || t.kind === "tv") ?? picks[0];
  // The pick's poster lends its colour to the light around it.
  const colored = first ? await Promise.all(picks.map((t) => (t === first ? withColors(t) : t))) : [];
  readColorsLater(colored);
  const all = colored.map((t) => ({
    slot: slotOf(t),
    pick: {
      id: t.id,
      name: t.name,
      kind: KIND_LABELS[t.kind],
      posterUrl: t.posterUrl,
      fullUrl: t.details.imageUrl,
      square: t.kind === "board_game",
      color: colorsOf(t).tint,
      where: startFrom(t.where.copies, subscriptionServices(t.where)),
      length: lengthLine(t),
      queuedBy: t.queuedBy,
    },
  }));
  const groups = SLOTS.map(([slot, name]) => ({ slot, name, picks: all.filter((t) => t.slot === slot).map((t) => t.pick) })).filter((g) => g.picks.length > 0);

  const rest = (
    <div className="grid grid-cols-1 items-start gap-9 md:grid-cols-2 md:gap-7">
      {aiConfigured() && (
        <section className="min-w-0 md:col-span-2 md:max-w-xl">
          <AskBox />
          <Link href="/log" className="mt-1 inline-flex min-h-11 items-center font-semibold text-accent">
            Say what you watched or played
          </Link>
        </section>
      )}
      {household.hasPlex && (
        <section className="min-w-0 md:col-span-2">
          <SectionTitle>New to Plex</SectionTitle>
          {arrivals.length === 0 ? (
            <p className="mt-2 text-muted">Nothing has been added in the last month.</p>
          ) : (
            <ul className="-mx-4 mt-3 flex gap-3 overflow-x-auto overscroll-x-contain px-4 py-1 md:-mx-1 md:gap-4 md:px-1">
              {arrivals.map((t) => (
                <li key={t.id} className="w-28 shrink-0 md:w-36">
                  <Link href={`/title/${t.id}`} className="block">
                    <Poster name={t.name} url={t.posterUrl} sizes="(min-width: 768px) 144px, 112px" className="w-full rounded-md!" />
                    <div className="mt-2 line-clamp-2 text-base leading-tight font-extrabold tracking-tight break-words">{t.name}</div>
                    <div className="mt-0.5 text-sm text-muted">
                      {KIND_LABELS[t.kind]}, {ago(t.addedAt)}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section>
        <SectionTitle>Up next</SectionTitle>
        {next.length === 0 && <p className="mt-2 text-muted">Nothing in progress. Start something and it stays here until you finish it.</p>}
        <ul className="divide-y divide-line">
          {next.map((u) => {
            const service = subscriptionServices(u.where).find((s) => s.mine)?.name;
            const { progress, next: episode, isBack } = u.show ?? {};
            const line =
              u.kind !== "tv"
                ? "In progress"
                : episode
                  ? `${isBack ? "New: season" : "Season"} ${episode.season}, episode ${episode.episode}${episode.aired ? "" : ` airs ${dateLabel(episode.airDate)}`}`
                  : u.season
                    ? `Watched up to season ${u.season}${u.episode ? `, episode ${u.episode}` : ""}`
                    : "Not started";
            return (
              <li key={u.id} className="flex items-center gap-3 py-3">
                <Link href={`/title/${u.id}`} className="flex min-w-0 flex-1 items-center gap-3.5">
                  <Poster name={u.name} url={u.posterUrl} sizes="44px" className="w-11" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-lg leading-tight font-extrabold tracking-tight">{u.name}</div>
                    <div className="truncate text-[15px] text-muted">{[line, service].filter(Boolean).join(" · ")}</div>
                    {progress && (
                      <div role="img" aria-label={`${progress.watched} of ${progress.total} episodes watched`} className="mt-2 h-1 bg-raised">
                        <div className="h-1 bg-accent" style={{ width: `${Math.round((progress.watched / progress.total) * 100)}%` }} />
                      </div>
                    )}
                  </div>
                </Link>
                {u.kind === "movie" && (
                  <form action={setStatus}>
                    <input type="hidden" name="titleId" value={u.id} />
                    <Submit name="status" value="finished" aria-label={`Finished ${u.name}`} className={BUTTON_QUIET}>
                      Finished
                    </Submit>
                  </form>
                )}
                {u.kind === "tv" && (!episode || episode.aired) && (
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

      <section>
        <SectionTitle>Changes on your services</SectionTitle>
        {changes.length === 0 && <p className="mt-2 text-muted">Nothing in your library has arrived on or left your services in the last month.</p>}
        <ul className="divide-y divide-line">
          {changes.map((c) => (
            <li key={`${c.titleId}${c.provider}${c.at.getTime()}`}>
              <Link href={`/title/${c.titleId}`} className="block py-3">
                <strong className={`font-extrabold ${c.change === "added" ? "text-good" : ""}`}>{c.change === "added" ? "Added." : "Left."}</strong>{" "}
                <span className="font-semibold">{c.name}</span>{" "}
                <span className="text-muted">
                  {c.change === "added" ? `is now on ${c.provider}` : `left ${c.provider}`}, {ago(c.at)}.
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );

  return (
    <Themed theme={NIGHT}>
    <div className="flex flex-col gap-4 md:gap-9">
      <div className="flex flex-wrap items-center justify-between gap-x-4 md:items-end">
        <PageTitle>Tonight</PageTitle>
        {shared && (
          <div role="group" aria-label="Who is watching" className="flex gap-5">
            <Chip href={href(false, mood)} active={!together}>
              Just me
            </Chip>
            <Chip href={href(true, mood)} active={together}>
              {household.members.length === 2 ? "Both of us" : "All of us"}
            </Chip>
          </div>
        )}
      </div>

      {moods.length > 1 && (
        <ChipRow label="Mood">
          <Chip href={href(together, null)} active={picks === ready}>
            Any mood
          </Chip>
          {moods.map((m) => (
            <Chip key={m.key} href={href(together, m.key)} active={picks !== ready && mood === m.key}>
              {m.name}
            </Chip>
          ))}
        </ChipRow>
      )}

      {groups.length > 0 ? (
        // The key starts again from the first pick when the list is for somebody else.
        <TonightPicks key={`${together}:${mood}`} groups={groups} first={first.id}>
          <div className="mt-5 md:mt-0">{rest}</div>
        </TonightPicks>
      ) : (
        <>
          <Empty>
            {queued === 0 ? (
              together ? (
                <>Nothing is in everyone&apos;s queue yet, and nothing in one queue looks right for all of you.</>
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
          {rest}
        </>
      )}
    </div>
    </Themed>
  );
}
