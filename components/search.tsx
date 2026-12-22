"use client";
// Search on a phone: a button in the tab bar that opens a full screen with the
// keyboard up. The person's own titles appear as they type; the search key, or
// the button under the field, looks through everything on Discover.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { FIND_LENGTH, FIND_MIN, type FoundTitle } from "@/lib/find";
import { Poster } from "./poster";
import { BUTTON_PRIMARY, CARD, FIELD } from "./ui";

const TYPING_PAUSE_MS = 200;

type Answer = { q: string; titles: FoundTitle[] | null };

export function SearchButton({ className, children }: { className: string; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [searching, startSearch] = useTransition();
  const q = text.trim();
  const long = q.length >= FIND_MIN;

  // The layout stays when the page changes, so close when it does: after a
  // result is opened, and after the phone's own back gesture.
  useEffect(() => dialog.current?.close(), [pathname]);

  // Searching from Discover changes only the query, so close when that arrives too.
  const wasSearching = useRef(false);
  useEffect(() => {
    if (wasSearching.current && !searching) dialog.current?.close();
    wasSearching.current = searching;
  }, [searching]);

  useEffect(() => {
    if (!long) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/find?${new URLSearchParams({ q })}`, { signal: abort.signal });
        if (!res.ok) throw new Error(`Search answered ${res.status}`);
        const { titles } = (await res.json()) as { titles: FoundTitle[] };
        setAnswer({ q, titles });
      } catch {
        if (!abort.signal.aborted) setAnswer({ q, titles: null });
      }
    }, TYPING_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [q, long]);

  const open = () => {
    dialog.current?.showModal();
    // In the same press, or an iPhone keeps its keyboard down.
    field.current?.focus();
    field.current?.select();
  };
  const everywhere = () => {
    if (long) startSearch(() => router.push(`/discover?${new URLSearchParams({ q })}`));
  };

  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={open} className={className}>
        {children}
      </button>
      <dialog
        ref={dialog}
        aria-label="Search"
        className="m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain bg-ground p-0 text-ink"
      >
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            everywhere();
          }}
          className="sticky top-0 z-10 flex gap-1 border-b border-line bg-ground py-2 pr-1 pl-4"
        >
          <input
            ref={field}
            type="search"
            aria-label="Search titles"
            placeholder="Movies, shows and games"
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={FIND_LENGTH}
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className={FIELD}
          />
          <button type="button" onClick={() => dialog.current?.close()} className="min-h-12 shrink-0 rounded-lg px-3 text-ink-soft">
            Cancel
          </button>
        </form>

        <div className="flex flex-col gap-4 px-4 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          {long ? (
            <>
              <button type="button" onClick={everywhere} disabled={searching} aria-busy={searching} className={`${BUTTON_PRIMARY} w-full ${searching ? "opacity-60" : ""}`}>
                <span className="truncate">{searching ? "Searching…" : `Search everywhere for “${q}”`}</span>
              </button>
              <Mine answer={answer} current={q} onOpen={() => dialog.current?.close()} />
            </>
          ) : (
            <p className="text-muted">Your own titles show up as you type. Press search to look through everything else.</p>
          )}
        </div>
      </dialog>
    </>
  );
}

/** The person's own matches. The last answer stays up while the next one is on its way. */
function Mine({ answer, current, onOpen }: { answer: Answer | null; current: string; onOpen: () => void }) {
  if (!answer) return null;
  const settled = answer.q === current;
  return (
    <section aria-label="In your library" aria-busy={!settled} className="flex flex-col gap-2">
      <h2 className="text-xs font-semibold tracking-wider text-muted uppercase">Yours</h2>
      <p role="status" className={answer.titles?.length ? "sr-only" : "text-muted"}>
        {answer.titles === null
          ? "Your titles could not be searched just now."
          : answer.titles.length === 0
            ? "Nothing you track, own or have on Plex matches."
            : `${answer.titles.length} of your titles match`}
      </p>
      <ul className="flex flex-col gap-2">
        {answer.titles?.map((t) => (
          <li key={t.id}>
            <Link href={`/title/${t.id}`} prefetch={false} onClick={onOpen} className={`${CARD} flex min-h-[68px] items-center gap-3 px-3 py-2`}>
              <Poster name={t.name} url={t.posterUrl} sizes="40px" className="w-10" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{t.name}</div>
                <div className="truncate text-[13px] text-muted">{t.meta}</div>
                {t.note && <div className="truncate text-[13px] text-ink-soft">{t.note}</div>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
