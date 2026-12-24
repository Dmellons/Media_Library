import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PoweredByBgg } from "@/components/bgg";
import { HappenedCard } from "@/components/happened";
import { Submit } from "@/components/submit";
import { BUTTON_PRIMARY, CARD, Empty, FIELD, PageTitle } from "@/components/ui";
import { aiConfigured } from "@/lib/ai";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { whoPlayed } from "@/lib/happened";
import { whatHappened } from "@/lib/happened-match";
import { today } from "@/lib/labels";
import { getHousehold, recentGuests } from "@/lib/queries";
import { ASK_LENGTH } from "@/lib/taste";

export const metadata: Metadata = { title: "Say what happened" };

const STATUS = { finished: "finished", some: "in_progress", started: "in_progress", stopped: "dropped" } as const;

async function Happened({ user, said }: { user: CurrentUser; said: string }) {
  const [{ members }, guests, events] = await Promise.all([
    getHousehold(user.householdId),
    recentGuests(user),
    whatHappened(user, said).catch((error) => {
      console.error("Could not read what happened:", error);
      return null;
    }),
  ]);
  if (!events) {
    return (
      <p role="alert" className={`${CARD} border border-line-strong px-4 py-3`}>
        The AI server did not answer just now. Try again in a moment, or mark it on the title&apos;s own page.
      </p>
    );
  }
  if (events.length === 0) return <Empty>No title in that. Name what you watched, played or read.</Empty>;
  return (
    <>
      <p className="text-muted">Check it, then save. Only your own library changes; a board game play is the whole household&apos;s.</p>
      <ul className="flex flex-col gap-4">
        {events.map(({ event, matches }, i) =>
          matches.length > 0 ? (
            <HappenedCard
              key={i}
              matches={matches}
              members={members.map(({ id, name }) => ({ id, name }))}
              guests={guests}
              today={today()}
              draft={{
                status: STATUS[event.outcome],
                date: event.date,
                rating: event.rating,
                play: { players: whoPlayed(event, members), date: event.date ?? undefined, minutes: event.minutes ?? undefined },
              }}
            />
          ) : (
            <li key={i} className={`${CARD} flex flex-col gap-1 p-4`}>
              <span className="text-xl leading-tight font-extrabold tracking-tight">{event.title}</span>
              <span className="text-muted">You don&apos;t have this yet.</span>
              <Link href={`/discover?${new URLSearchParams({ q: event.title })}`} prefetch={false} className="inline-flex min-h-11 items-center font-semibold text-accent">
                Find it to add
              </Link>
            </li>
          ),
        )}
      </ul>
      {events.some((e) => e.matches.some((m) => m.kind === "board_game")) && <PoweredByBgg />}
    </>
  );
}

export default async function Log({ searchParams }: PageProps<"/log">) {
  const user = await requireUser();
  if (!aiConfigured()) notFound();
  const raw = (await searchParams).q;
  const said = (Array.isArray(raw) ? raw[0] : (raw ?? "")).replace(/\s+/g, " ").trim().slice(0, ASK_LENGTH);
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageTitle>What happened?</PageTitle>
      <Form action="/log" className="flex flex-col gap-3">
        <label htmlFor="happened" className="text-muted">
          Say what you watched, played or read. Your phone&apos;s keyboard can take it down as you speak.
        </label>
        <textarea
          key={said}
          id="happened"
          name="q"
          required
          rows={3}
          maxLength={ASK_LENGTH}
          defaultValue={said}
          placeholder="We finished Shōgun last night, and I won at Catan against Sam"
          className={`${FIELD} py-3`}
        />
        <Submit pendingLabel="Reading…" className={BUTTON_PRIMARY}>
          Fill it in
        </Submit>
      </Form>
      {said && (
        <Suspense key={said} fallback={<p role="status" className="text-muted">Working out what that was…</p>}>
          <Happened user={user} said={said} />
        </Suspense>
      )}
    </div>
  );
}
