// Suggestions on the Discover screen: a box to ask in words, and a list picked
// from what the person likes. Each card says why it is there and can be answered.
import Link from "next/link";
import { askSuggestions, moreSuggestions, queueSuggestion, rateSuggestion, seenSuggestion } from "@/app/suggestion-actions";
import type { CurrentUser } from "@/lib/auth";
import { KIND_LABELS, metaLine, type Kind } from "@/lib/labels";
import { subscriptionServices, whereLine } from "@/lib/queries";
import { lastTurnedDown, latestBatch, suggestionsFor, type SuggestionCard } from "@/lib/suggest";
import { ASK_LENGTH } from "@/lib/taste";
import { Poster } from "./poster";
import { Sheet } from "./sheet";
import { Submit } from "./submit";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, Chip, ChipRow, Empty, FIELD, SectionTitle } from "./ui";

type Viewer = Pick<CurrentUser, "id" | "householdId">;

const PROBLEMS: Record<string, string> = {
  busy: "Your last request is still being answered. Give it a moment and try again.",
  nothing: "Nothing new came back for that. Try putting it another way.",
  unreachable: "The AI server did not answer just now. Your request is still here to try again.",
};

export function AskForm({ asked, problem }: { asked: string; problem: string }) {
  return (
    <form action={askSuggestions} className="flex flex-col gap-2">
      <label htmlFor="prompt" className="text-[13px] text-muted">
        Or ask for something
      </label>
      <div className="flex gap-2">
        <input
          // A new request replaces what the box held.
          key={asked}
          id="prompt"
          name="prompt"
          required
          maxLength={ASK_LENGTH}
          defaultValue={asked}
          enterKeyHint="go"
          autoComplete="off"
          placeholder="A short, funny film"
          className={FIELD}
        />
        <Submit pendingLabel="Thinking…" className={`${BUTTON_QUIET} min-h-12 shrink-0`}>
          Suggest
        </Submit>
      </div>
      {PROBLEMS[problem] && (
        <p role="alert" className="text-sm text-accent">
          {PROBLEMS[problem]}
        </p>
      )}
    </form>
  );
}

function WhereNote({ card }: { card: SuggestionCard }) {
  const have = whereLine(card.where);
  if (have) return <p className="text-[13px] font-semibold text-good">{have}</p>;
  const elsewhere = subscriptionServices(card.where).map((s) => s.name);
  if (elsewhere.length === 0) return null;
  const shown = elsewhere.slice(0, 2).join(", ");
  return (
    <p className="text-[13px] text-muted">
      On {shown}
      {elsewhere.length > 2 ? ` and ${elsewhere.length - 2} more` : ""}, not one of yours
    </p>
  );
}

function Card({ card }: { card: SuggestionCard }) {
  const hidden = <input type="hidden" name="titleId" value={card.titleId} />;
  const game = card.kind === "video_game";
  return (
    <li className={`${CARD} flex flex-col justify-between gap-3 p-3 md:p-4`}>
      <Link href={`/title/${card.titleId}`} prefetch={false} className="flex gap-3">
        <Poster name={card.name} url={card.posterUrl} sizes="80px" className="w-20 self-start" />
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="leading-snug font-semibold">{card.name}</h3>
          <p className="text-[13px] text-muted">{metaLine(card)}</p>
          <WhereNote card={card} />
          {card.reason && <p className="mt-0.5 text-sm text-ink-soft">{card.reason}</p>}
        </div>
      </Link>
      <div className="flex gap-2">
        <form action={queueSuggestion} className="flex-1">
          {hidden}
          <Submit aria-label={`Add ${card.name} to your queue`} className={`${BUTTON_PRIMARY} w-full px-2!`}>
            Add to queue
          </Submit>
        </form>
        <form action={rateSuggestion}>
          {hidden}
          <Submit name="feedback" value="not_interested" aria-label={`${card.name} is not for me`} className={`${BUTTON_QUIET} px-3!`}>
            Not for me
          </Submit>
        </form>
        <Sheet label={<MoreIcon label={`More answers for ${card.name}`} />} title={card.name} buttonClassName={`${BUTTON_QUIET} w-11 shrink-0 px-0! ${card.moreLikeThis ? "border-accent text-accent" : ""}`}>
          <form action={rateSuggestion}>
            {hidden}
            <Submit name="feedback" value={card.moreLikeThis ? "none" : "more_like_this"} aria-pressed={card.moreLikeThis} className={`${BUTTON_QUIET} w-full ${card.moreLikeThis ? "border-accent text-accent" : ""}`}>
              {card.moreLikeThis ? "✓ More like this" : "More like this"}
            </Submit>
            <p className="mt-2 text-[13px] text-muted">Your next suggestions will lean this way.</p>
          </form>
          <form action={seenSuggestion} className="grid grid-cols-5 gap-2 border-t border-line pt-4">
            {hidden}
            <p className="col-span-5 font-semibold">Already {game ? "played" : "seen"} it? Rate it.</p>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <Submit key={n} name="rating" value={n} aria-label={`${n} out of 10`} className="min-h-12 rounded-lg border border-line-strong font-display text-lg font-bold">
                {n}
              </Submit>
            ))}
            <Submit className={`${BUTTON_QUIET} col-span-5`}>{game ? "Played" : "Seen"} it, no rating</Submit>
          </form>
        </Sheet>
      </div>
    </li>
  );
}

function MoreIcon({ label }: { label: string }) {
  return (
    <>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
        <circle cx="5" cy="12" r="2" />
        <circle cx="12" cy="12" r="2" />
        <circle cx="19" cy="12" r="2" />
      </svg>
      <span className="sr-only">{label}</span>
    </>
  );
}

const Cards = ({ cards }: { cards: SuggestionCard[] }) => (
  <ul className="grid gap-2.5 md:grid-cols-2 md:gap-4">
    {cards.map((card) => (
      <Card key={card.titleId} card={card} />
    ))}
  </ul>
);

/** Shown for ten minutes after "Not for me", since that button hides a title for good. */
async function Undo({ user }: { user: Viewer }) {
  const last = await lastTurnedDown(user);
  if (!last) return null;
  return (
    <form action={rateSuggestion} role="status" className={`${CARD} flex items-center justify-between gap-3 py-1 pr-1 pl-4`}>
      <input type="hidden" name="titleId" value={last.titleId} />
      <span className="min-w-0 text-sm text-muted">{last.name} won&apos;t be suggested again.</span>
      <Submit name="feedback" value="none" className="min-h-11 rounded-lg px-3 font-semibold text-accent">
        Undo
      </Submit>
    </form>
  );
}

/** The answers to one request, best first. */
export async function AskedFor({ user, asked }: { user: Viewer; asked: string }) {
  const { cards, madeAt } = await latestBatch(user, asked);
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <SectionTitle>What I found</SectionTitle>
        <Link href="/discover" className="inline-flex min-h-11 shrink-0 items-center px-2 text-accent">
          Back to For you
        </Link>
      </div>
      <Undo user={user} />
      {cards.length > 0 ? <Cards cards={cards} /> : <Empty>{madeAt ? "You have been through all of these. Ask again for more." : "Press Suggest to get an answer to this."}</Empty>}
    </section>
  );
}

const KINDS: { kind: Kind; label: string }[] = [
  { kind: "movie", label: "Movies" },
  { kind: "tv", label: "Shows" },
  { kind: "video_game", label: `${KIND_LABELS.video_game}s` },
];

export async function ForYou({ user, kind, nothingNew, unreachable }: { user: Viewer; kind: string; nothingNew: boolean; unreachable: boolean }) {
  const { cards, outcome } = await suggestionsFor(user);
  const kinds = KINDS.filter((k) => cards.some((c) => c.kind === k.kind));
  const chosen = kinds.length > 1 ? kinds.find((k) => k.kind === kind)?.kind : undefined;
  const shown = chosen ? cards.filter((c) => c.kind === chosen) : cards;
  const note = unreachable || outcome === "unreachable"
    ? "TMDB and IGDB could not be reached just now, so there are no new suggestions. Try again in a little while."
    : nothingNew
      ? "There is nothing new to suggest yet. Rating a few more titles gives it more to go on."
      : null;

  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>For you</SectionTitle>
      {note && (
        <p role="status" className={`${CARD} border border-line-strong px-4 py-3 text-sm`}>
          {note}
        </p>
      )}
      <Undo user={user} />
      {kinds.length > 1 && (
        <ChipRow label="Kind">
          <Chip href="/discover" active={!chosen}>
            All
          </Chip>
          {kinds.map((k) => (
            <Chip key={k.kind} href={`/discover?kind=${k.kind}`} active={chosen === k.kind}>
              {k.label}
            </Chip>
          ))}
        </ChipRow>
      )}
      {shown.length > 0 ? (
        <>
          <Cards cards={shown} />
          <form action={moreSuggestions}>
            <Submit pendingLabel="Looking…" className={`${BUTTON_QUIET} w-full md:w-auto`}>
              Show me others
            </Submit>
          </form>
        </>
      ) : (
        !note && (
          <Empty>
            {outcome === "no_taste"
              ? "Search for a few titles you like and add or rate them. Suggestions based on them will appear here."
              : "There is nothing new to suggest yet. Rating a few more titles gives it more to go on."}
          </Empty>
        )
      )}
    </section>
  );
}

export function FindingSuggestions() {
  return (
    <section aria-busy="true" className="flex flex-col gap-3">
      <SectionTitle>For you</SectionTitle>
      <p role="status" className="text-muted">
        Finding things you might like. The first time takes a few seconds.
      </p>
      <ul aria-hidden="true" className="grid gap-2.5 md:grid-cols-2 md:gap-4">
        {[0, 1, 2, 3].map((n) => (
          <li key={n} className={`${CARD} h-[200px] motion-safe:animate-pulse`} />
        ))}
      </ul>
    </section>
  );
}
