"use client";
// The barcode scanner: point the camera at a barcode (or type the digits),
// confirm which title it is and its format, add it, and go straight on to the
// next one, so a whole shelf goes in at one sitting.
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import type { IScannerControls } from "@zxing/browser";
import { saveScan, scanLookup, scanSearch } from "@/app/scan-actions";
import { kindOfFormat, normalizeBarcode, isIsbn, sameBox, type Format, type KindHint } from "@/lib/barcode";
import type { Candidate, Candidates, ScanResult } from "@/lib/barcode-lookup";
import { FORMAT_LABELS, KIND_LABELS, PLATFORMS_BY_FORMAT, copyLabel, platformFor } from "@/lib/labels";
import { PoweredByBgg } from "./bgg";
import { Poster } from "./poster";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, FIELD } from "./ui";

const FORMATS: Format[] = ["bluray_4k", "bluray", "dvd", "game_disc", "game_cartridge", "board_game", "hardcover", "paperback", "graphic_novel", "comic_issue", "audiobook"];

type Choice = { type: "title"; candidate: Candidate } | { type: "none" } | null;
/** What to search for: the format the person picked says more than the lookup did. */
const kindFor = (format: Format | null, looked: KindHint): KindHint => (format ? kindOfFormat(format) : looked);
/** How long to keep looking for the five small digits beside a barcode, which a comic has and a camera often misses at first. */
const EXTRA_DIGITS_MS = 700;
/** The place a search of each kind is made, for saying that it could not be reached. */
const SEARCHED_AT: Partial<Record<KindHint, string>> = { board_game: "BoardGameGeek", book: "Open Library", comic: "The comic search" };
const keyOf = (c: Candidate) => `${c.source}:${c.kind}:${c.sourceId}`;

/** `onCode` returns false to say "ignored, keep reading". */
function Camera({ onCode }: { onCode: (code: string) => boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"starting" | "on" | "denied" | "none">("starting");
  const sent = useRef(false);

  useEffect(() => {
    let controls: IScannerControls | undefined;
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setState("none");
        return;
      }
      const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType, ResultMetadataType }] = await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
      const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]]]);
      const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });
      let bare: { code: string; since: number } | null = null;
      try {
        const c = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } } },
          video.current!,
          (result) => {
            if (!result || sent.current) return;
            const main = result.getText();
            const beside = result.getResultMetadata()?.get(ResultMetadataType.UPC_EAN_EXTENSION);
            const extra = typeof beside === "string" && beside.length === 5 ? beside : "";
            if (!extra && !isIsbn(main)) {
              if (bare?.code !== main) bare = { code: main, since: Date.now() };
              if (Date.now() - bare.since < EXTRA_DIGITS_MS) return;
            }
            if (!onCode(main + extra)) return;
            sent.current = true;
            navigator.vibrate?.(60);
          },
        );
        if (cancelled) c.stop();
        else {
          controls = c;
          setState("on");
        }
      } catch (error) {
        console.error("Camera unavailable:", error);
        if (!cancelled) setState(error instanceof DOMException && error.name === "NotAllowedError" ? "denied" : "none");
      }
    })();
    return () => {
      cancelled = true;
      controls?.stop();
    };
  }, [onCode]);

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-black md:aspect-video">
      <video ref={video} muted playsInline className="h-full w-full object-cover" />
      {state === "on" && <div aria-hidden="true" className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-lg border-2 border-accent/80" />}
      {state !== "on" && (
        <p role="status" className="absolute inset-0 flex items-center justify-center p-6 text-center text-ink-soft">
          {state === "starting"
            ? "Starting the camera…"
            : state === "denied"
              ? "The camera is blocked for this site. Allow it in the browser's settings, or type the number under the bars below."
              : "No camera is available here. Type the number under the bars below."}
        </p>
      )}
    </div>
  );
}

/** Asks for the part of a comic's barcode that says which issue it is. */
function ExtraDigits({ code, pending, onCode }: { code: string; pending: boolean; onCode: (code: string) => void }) {
  const [digits, setDigits] = useState("");
  const whole = /^\d{5}$/.test(digits) ? normalizeBarcode(code + digits) : null;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (whole) onCode(whole);
      }}
      className="flex flex-col gap-2"
    >
      <label htmlFor="extra-digits" className="text-sm">
        This barcode is the same for every issue of the series. To find this one, type the five small digits beside it.
      </label>
      <div className="flex gap-2">
        <input
          id="extra-digits"
          value={digits}
          onChange={(e) => setDigits(e.target.value.replace(/\D/g, "").slice(0, 5))}
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint="search"
          placeholder="01211"
          className={FIELD}
        />
        <button disabled={pending || !whole} className={`${BUTTON_QUIET} shrink-0 disabled:opacity-50`}>
          Find it
        </button>
      </div>
    </form>
  );
}

export function Scanner() {
  const [scanning, setScanning] = useState(true);
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<Choice>(null);
  const [format, setFormat] = useState<Format | null>(null);
  const [platform, setPlatform] = useState<string | null>(null);
  const [edition, setEdition] = useState("");
  const [label, setLabel] = useState("");
  const [search, setSearch] = useState("");
  const [searched, setSearched] = useState<Candidates | null>(null);
  const [added, setAdded] = useState<{ name: string; format: string }[]>([]);
  const [pending, start] = useTransition();
  const firstChoice = useRef<HTMLButtonElement>(null);
  // Only the latest lookup counts: a camera read and a typed code can overlap.
  const latest = useRef(0);
  // The box just added is often still in front of the camera; don't read it again straight away.
  const finished = useRef<{ code: string; at: number } | null>(null);
  const lookup = useCallback((code: string) => {
    const mine = ++latest.current;
    setScanning(false);
    setError(null);
    start(async () => {
      const r = await scanLookup(code);
      if (mine !== latest.current) return;
      if ("error" in r) {
        setError(r.error);
        setScanning(true);
        return;
      }
      setResult(r);
      setFormat(r.format);
      setPlatform(r.platform);
      setEdition("");
      setLabel(r.query || r.rawTitle || "");
      setSearch(r.query);
      setSearched(null);
      const pick = r.confirmed[0] ?? (r.candidates.length === 1 ? r.candidates[0] : undefined);
      setChoice(pick ? { type: "title", candidate: pick } : null);
    });
  }, []);

  const fromCamera = useCallback(
    (code: string) => {
      const last = finished.current;
      if (last && Date.now() - last.at < 5000 && sameBox(code, last.code)) return false;
      lookup(code);
      return true;
    },
    [lookup],
  );


  useEffect(() => {
    if (result) firstChoice.current?.focus();
  }, [result]);

  const reset = () => {
    latest.current++;
    if (result) finished.current = { code: result.code, at: Date.now() };
    setResult(null);
    setChoice(null);
    setTyped("");
    setError(null);
    setScanning(true);
  };

  const save = () => {
    if (!result || !format || !choice) return;
    start(async () => {
      const r = await saveScan({
        code: result.code,
        format,
        platform: platformFor(format, platform),
        edition,
        ...(choice.type === "title"
          ? choice.candidate.titleId
            ? { titleId: choice.candidate.titleId }
            : { candidate: choice.candidate }
          : { label }),
      });
      if ("error" in r) {
        setError(r.error);
        return;
      }
      setAdded((list) => [{ name: r.name, format: copyLabel({ format, platform: platformFor(format, platform) }) }, ...list]);
      reset();
    });
  };

  const kind = kindFor(format, result?.kind ?? "screen");
  const searchFor = (k: KindHint) =>
    start(async () => {
      const mine = latest.current;
      const found = await scanSearch(search, k);
      if (mine === latest.current) setSearched(found);
    });
  /** Picking a format of another kind looks again, among titles of that kind. */
  const pickFormat = (f: Format) => {
    setFormat(f);
    const next = kindFor(f, "screen");
    if (next === kind || result?.confirmed.length) return;
    // Books and collected comics come from one catalogue, so what was found still stands.
    const reading = (k: KindHint) => k === "book" || k === "comic";
    if (reading(next) && reading(kind) && options.some((o) => o.source === "openlibrary")) return;
    setChoice(null);
    if (search.trim().length >= 2) searchFor(next);
  };

  const options = [...(result?.confirmed ?? []), ...(searched?.candidates ?? result?.candidates ?? [])].filter(
    (c, i, all) => all.findIndex((o) => keyOf(o) === keyOf(c)) === i,
  );

  return (
    <div className="flex flex-col gap-5">
      {scanning && !pending && <Camera onCode={fromCamera} />}

      {!result && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) lookup(typed);
          }}
          className="flex flex-col gap-2"
        >
          <label htmlFor="code" className="text-[13px] text-muted">
            Or type the number under the bars. For a comic, add the five small digits beside them.
          </label>
          <div className="flex gap-2">
            <input
              id="code"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              inputMode="numeric"
              autoComplete="off"
              enterKeyHint="search"
              placeholder="883929543236"
              className={FIELD}
            />
            <button disabled={pending} className={`${BUTTON_QUIET} shrink-0`}>
              Look up
            </button>
          </div>
        </form>
      )}

      {pending && !result && <p role="status" className="text-muted">Looking it up…</p>}
      {error && (
        <p role="alert" className={`${CARD} border border-line-strong px-4 py-3 text-sm`}>
          {error}
        </p>
      )}

      {result && (
        <section aria-label="Confirm the scan" className={`${CARD} flex flex-col gap-4 border border-accent p-4`}>
          <p className="text-[13px] text-muted">
            Scanned {result.code}
            {result.confirmed.length
              ? " · scanned here before"
              : result.rawTitle
                ? ` · the lookup returned “${result.rawTitle}”`
                : result.lookupFailed
                  ? " · the lookup service could not be reached"
                  : " · the lookup service does not know this code"}
          </p>
          {result.alreadyOwned.length > 0 && (
            <p className="text-sm text-accent">
              Already on your shelf as {result.alreadyOwned.join(", ")}. Adding it again adds a second copy.
            </p>
          )}

          {result.comic === "needs_metron" && (
            <p className="text-sm text-muted">Single comics are looked up at Metron, which is not connected yet. Save it with just a name and match it later from the Shelf.</p>
          )}
          {result.comic === "needs_digits" && <ExtraDigits code={result.code} pending={pending} onCode={lookup} />}

          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="mb-2 font-semibold">Which title is this?</legend>
            {options.map((c, i) => {
              const on = choice?.type === "title" && keyOf(choice.candidate) === keyOf(c);
              return (
                <button
                  key={keyOf(c)}
                  ref={i === 0 ? firstChoice : undefined}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setChoice({ type: "title", candidate: c })}
                  className={`flex min-h-14 items-center gap-3 rounded-lg border px-2 py-1.5 text-left ${on ? "border-accent bg-[#2a2210]" : "border-line-strong"}`}
                >
                  <Poster name={c.name} url={c.posterUrl} sizes="32px" className="w-8" />
                  <span>
                    <span className="font-semibold">{c.name}</span>
                    <span className="text-muted">
                      {c.year ? ` (${c.year})` : ""} · {[KIND_LABELS[c.kind], c.by].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </button>
              );
            })}
            {kind === "board_game" && options.some((c) => c.source === "bgg") && <PoweredByBgg />}
            {options.length === 0 && (searched ?? { failed: result.searchFailed }).failed && (
              <p role="alert" className="text-sm text-muted">
                {SEARCHED_AT[kind] ?? "The search"} could not be reached just now. Search again in a moment, or save it with just a name and match it later from the Shelf.
              </p>
            )}

            <div className="flex gap-2">
              <label htmlFor="scan-search" className="sr-only">
                Search for the title
              </label>
              <input
                id="scan-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    searchFor(kind);
                  }
                }}
                placeholder={kind === "book" ? "Title and author" : kind === "comic" ? "Series and number, such as Saga #12" : "Search for it"}
                enterKeyHint="search"
                className={FIELD}
              />
              <button
                type="button"
                disabled={pending}
                onClick={() => searchFor(kind)}
                className={`${BUTTON_QUIET} shrink-0`}
              >
                Search
              </button>
            </div>
            {searched && !searched.failed && searched.candidates.length === 0 && <p className="text-sm text-muted">Nothing found for “{search}”.</p>}

            <button
              type="button"
              aria-pressed={choice?.type === "none"}
              onClick={() => setChoice({ type: "none" })}
              className={`min-h-11 rounded-lg border px-3 text-left ${choice?.type === "none" ? "border-accent bg-[#2a2210]" : "border-line-strong"}`}
            >
              None of these: save it with just a name
            </button>
            {choice?.type === "none" && (
              <label className="flex flex-col gap-1 text-[13px] text-muted">
                Name to show on the shelf
                <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={200} className={FIELD} />
              </label>
            )}
          </fieldset>

          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="mb-2 font-semibold">Format</legend>
            <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
              {FORMATS.map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={format === f}
                  onClick={() => pickFormat(f)}
                  className={`inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 font-medium whitespace-nowrap ${
                    format === f ? "border-accent bg-accent text-on-accent" : "border-line-strong"
                  }`}
                >
                  {FORMAT_LABELS[f]}
                </button>
              ))}
            </div>
          </fieldset>

          {format && PLATFORMS_BY_FORMAT[format] && (
            <fieldset className="flex min-w-0 flex-col gap-2">
              <legend className="mb-2 font-semibold">Console (optional)</legend>
              <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
                {PLATFORMS_BY_FORMAT[format].map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={platform === p}
                    onClick={() => setPlatform(platform === p ? null : p)}
                    className={`inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 font-medium whitespace-nowrap ${
                      platform === p ? "border-accent bg-accent text-on-accent" : "border-line-strong"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          <label className="flex flex-col gap-1 text-[13px] text-muted">
            Edition (optional)
            <input value={edition} onChange={(e) => setEdition(e.target.value)} placeholder={kind === "book" || kind === "comic" ? "Signed, first printing, variant cover…" : "Steelbook, Collector's edition…"} maxLength={200} className={FIELD} />
          </label>

          <div className="flex flex-col gap-2 md:flex-row">
            <button
              type="button"
              onClick={save}
              disabled={pending || !format || !choice || (choice.type === "none" && !label.trim())}
              className={`${BUTTON_PRIMARY} disabled:opacity-50 md:flex-1`}
            >
              {pending ? "Adding…" : "Add and keep scanning"}
            </button>
            <button type="button" onClick={reset} className={BUTTON_QUIET}>
              Skip
            </button>
          </div>
          {(!format || !choice) && <p className="text-[13px] text-muted">Pick {!choice ? "the title" : ""}{!choice && !format ? " and " : ""}{!format ? "a format" : ""} to add it.</p>}
        </section>
      )}

      {added.length > 0 && (
        <section aria-label="Added this session" className="flex flex-col gap-2">
          <h2 className="font-display text-lg font-bold">Added this session · {added.length}</h2>
          <ul className={`${CARD} divide-y divide-line px-4`}>
            {added.map((a, i) => (
              <li key={i} className="flex justify-between gap-4 py-2.5">
                <span className="truncate">{a.name}</span>
                <span className="shrink-0 text-[13px] text-muted">{a.format}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
