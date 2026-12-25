import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { setStatus } from "@/app/actions";
import { askSuggestions } from "@/app/suggestion-actions";
import { AskBox } from "@/components/ask-box";
import { PoweredByBgg } from "@/components/bgg";
import { Poster } from "@/components/poster";
import { Submit } from "@/components/submit";
import { BUTTON_QUIET, CARD, Empty, PageTitle } from "@/components/ui";
import { aiConfigured } from "@/lib/ai";
import { askLibrary, pickCards } from "@/lib/ask-library";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { metaLine, STATUS_LABELS } from "@/lib/labels";
import { meaningConfigured } from "@/lib/meanings";
import { whereLine } from "@/lib/queries";
import { ASK_LENGTH } from "@/lib/taste";

export const metadata: Metadata = { title: "Ask" };

const EXAMPLES = ["Something short and funny for tonight", "A board game for four in under an hour", "Films we own that we haven't watched", "A tense show to concentrate on"];
const BY_MEANING = ["Something like Severance but lighter", "A story about somebody starting over"];

const askUrl = (q: string) => `/ask?${new URLSearchParams({ q })}`;

async function Answered({ user, question }: { user: CurrentUser; question: string }) {
  const answer = await askLibrary(user, question).catch((error) => {
    console.error("Could not answer a question about the library:", error);
    return null;
  });
  if (!answer) {
    return (
      <p role="alert" className={`${CARD} border border-line-strong px-4 py-3`}>
        The AI server did not answer just now. Try again in a moment, or use Search or the Library instead.
      </p>
    );
  }
  const cards = await pickCards(user, answer.picks);
  return (
    <div className="flex flex-col gap-4">
      {answer.understood.length > 0 && <p className="text-sm text-muted">Looked for: {answer.understood.join(" · ")}</p>}
      {cards.length === 0 && <Empty>Nothing you have fits that. Try asking for less at once.</Empty>}
      <ul className="divide-y divide-line">
        {cards.map((c) => (
          <li key={c.id} className="flex items-start gap-3 py-4">
            <Link href={`/title/${c.id}`} className="flex min-w-0 flex-1 gap-3.5">
              <Poster name={c.name} url={c.posterUrl} square={c.kind === "board_game"} sizes="80px" className="w-20 self-start" />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-xl leading-tight font-extrabold tracking-tight">{c.name}</span>
                <span className="text-sm text-muted">{[metaLine(c), c.status && STATUS_LABELS[c.status]].filter(Boolean).join(" · ")}</span>
                {whereLine(c.where) && <span className="text-sm font-semibold text-good">{whereLine(c.where)}</span>}
                {c.reason && <span className="mt-1 text-ink-soft">{c.reason}</span>}
              </span>
            </Link>
            {!c.status && (
              <form action={setStatus}>
                <input type="hidden" name="titleId" value={c.id} />
                <Submit name="status" value="queued" aria-label={`Add ${c.name} to your queue`} className={BUTTON_QUIET}>
                  Queue
                </Submit>
              </form>
            )}
          </li>
        ))}
      </ul>
      {answer.fits > cards.length && cards.length > 0 && <p className="text-sm text-muted">{answer.closest ? `Chosen from the ${answer.fits} closest.` : `Chosen from ${answer.fits} that fit.`}</p>}
      {cards.some((c) => c.kind === "board_game") && <PoweredByBgg />}
      <form action={askSuggestions}>
        <input type="hidden" name="prompt" value={question} />
        <Submit pendingLabel="Thinking…" className={BUTTON_QUIET}>
          Suggest things I don&apos;t have
        </Submit>
      </form>
    </div>
  );
}

export default async function Ask({ searchParams }: PageProps<"/ask">) {
  const user = await requireUser();
  if (!aiConfigured()) notFound();
  const raw = (await searchParams).q;
  const question = (Array.isArray(raw) ? raw[0] : (raw ?? "")).replace(/\s+/g, " ").trim().slice(0, ASK_LENGTH);
  return (
    <div className="flex flex-col gap-6">
      <PageTitle>Ask</PageTitle>
      <AskBox asked={question} />
      {question ? (
        <Suspense key={question} fallback={<p role="status" className="text-muted">Looking through what you have…</p>}>
          <Answered user={user} question={question} />
        </Suspense>
      ) : (
        <section className="flex flex-col">
          <p className="text-muted">It looks through what you track, and what your household owns or has on Plex.</p>
          <ul className="mt-2 divide-y divide-line">
            {[...(meaningConfigured() ? BY_MEANING : []), ...EXAMPLES].map((q) => (
              <li key={q}>
                {/* Not read ahead: every one of these is a question to the AI server. */}
                <Link href={askUrl(q)} prefetch={false} className="flex min-h-12 items-center py-2 font-semibold text-accent">
                  {q}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
