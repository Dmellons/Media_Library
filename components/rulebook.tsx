"use client";
// Asking a game's rulebook. The PDF is read here in the browser and only its
// words are sent, so a large file does not have to be uploaded and is not kept.
import { useRef, useState } from "react";
import { addRulebook, askRulebook, removeRulebook } from "@/app/ai-actions";
import { RULES_LENGTH, type RulesAnswer } from "@/lib/rules";
import { Submit } from "./submit";
import { BUTTON_PRIMARY, BUTTON_QUIET, FIELD } from "./ui";

async function pagesOf(file: File): Promise<string[]> {
  // The build for older browsers, because a phone may be a few years behind.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const worker = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  try {
    const task = pdfjs.getDocument({ data: await file.arrayBuffer(), worker: pdfjs.PDFWorker.create({ port: worker }) });
    const pdf = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= Math.min(pdf.numPages, 500); n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent();
      pages.push(items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join(""));
    }
    await task.destroy();
    return pages;
  } finally {
    worker.terminate();
  }
}

export function Rulebook({ titleId, books }: { titleId: string; books: { id: string; name: string; pages: number }[] }) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"reading" | "asking" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<RulesAnswer | null>(null);

  const add = async (chosen: File | undefined) => {
    if (!chosen) return;
    setError(null);
    setBusy("reading");
    try {
      setError((await addRulebook(titleId, chosen.name, await pagesOf(chosen)))?.error ?? null);
    } catch (e) {
      const locked = e instanceof Error && e.name === "PasswordException";
      setError(locked ? "That PDF is locked with a password." : "That file could not be read. It has to be a PDF.");
    }
    setBusy(null);
    if (file.current) file.current.value = "";
  };
  const ask = async (form: FormData) => {
    setError(null);
    setAnswer(null);
    setBusy("asking");
    const said = await askRulebook(titleId, String(form.get("question") ?? "")).catch(() => ({ error: "The app could not be reached. Try again." }));
    setBusy(null);
    if ("error" in said) setError(said.error);
    else setAnswer(said);
  };

  return (
    <div className="flex flex-col gap-4">
      {books.length > 0 && (
        <form
          onSubmit={(e) => {
            // Not `action`, which would empty the box: the question stays beside its answer.
            e.preventDefault();
            void ask(new FormData(e.currentTarget));
          }}
          className="flex flex-col gap-2"
        >
          <label htmlFor="rules" className="text-sm text-muted">
            Ask about the rules
          </label>
          <div className="flex gap-2">
            <input id="rules" name="question" required maxLength={RULES_LENGTH} enterKeyHint="go" autoComplete="off" placeholder="Can I play two cards in a turn?" className={FIELD} />
            <button disabled={busy !== null} className={`${BUTTON_PRIMARY} shrink-0`}>
              {busy === "asking" ? "Looking…" : "Ask"}
            </button>
          </div>
        </form>
      )}
      {answer && (
        <div role="status" className="flex flex-col gap-3">
          {!answer.found && <p className="font-semibold">The rulebook does not seem to settle that.</p>}
          <p className="max-w-prose text-lg leading-snug">{answer.answer}</p>
          {answer.quotes.map((q) => (
            <figure key={`${q.book}${q.page}${q.words}`} className="border-l-2 border-line-strong pl-3">
              <blockquote className="text-ink-soft">“{q.words}”</blockquote>
              <figcaption className="text-sm text-muted">
                Page {q.page} of the PDF{books.length > 1 && `, ${q.book}`}
              </figcaption>
            </figure>
          ))}
          {answer.found && answer.quotes.length === 0 && <p className="text-sm text-muted">No line in the rulebook could be found that says this, so check it before you go by it.</p>}
        </div>
      )}
      {error && (
        <p role="alert" className="text-ink-soft">
          {error}
        </p>
      )}
      {books.length === 0 && <p className="text-ink-soft">Add the rulebook as a PDF and ask it questions while you play. Most publishers have it on their site.</p>}
      <div className="flex flex-col">
        {books.map((b) => (
          <form key={b.id} action={removeRulebook} className="flex items-center gap-3 border-t border-line py-1">
            <input type="hidden" name="rulebookId" value={b.id} />
            <span className="min-w-0 flex-1 truncate text-sm text-muted">
              {b.name}, {b.pages} {b.pages === 1 ? "page" : "pages"}
            </span>
            <Submit aria-label={`Remove ${b.name}`} className="min-h-11 px-2 text-sm text-muted underline">
              Remove
            </Submit>
          </form>
        ))}
      </div>
      <input ref={file} type="file" accept="application/pdf,.pdf" aria-label="The rulebook, a PDF" className="sr-only" tabIndex={-1} onChange={(e) => void add(e.target.files?.[0])} />
      <button type="button" disabled={busy !== null} onClick={() => file.current?.click()} className={`${BUTTON_QUIET} self-start`}>
        {busy === "reading" ? "Reading the PDF…" : books.length ? "Add another rulebook" : "Add the rulebook"}
      </button>
    </div>
  );
}
