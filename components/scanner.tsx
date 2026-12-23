"use client";
// The scan screen: point the camera at a barcode (or type the digits), or take
// a photo of the cover, confirm which title it is and its format, add it, and
// go straight on to the next one, so a whole shelf goes in at one sitting.
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import type { IScannerControls } from "@zxing/browser";
import { coverLookup, saveScan, scanLookup, scanSearch } from "@/app/scan-actions";
import { isIsbn, kindOfFormat, normalizeBarcode, sameBox, type Format, type KindHint } from "@/lib/barcode";
import { readExtraDigits } from "@/lib/barcode-extra";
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
const justDone = (code: string) => ({ code, at: Date.now() });
const keyOf = (c: Candidate) => `${c.source}:${c.kind}:${c.sourceId}`;

type Mode = "barcode" | "cover";
const INSTEAD: Record<Mode, string> = { barcode: "type the number under the bars", cover: "choose a photo" };

/** The longest side of a photo sent to be read, in pixels: enough for small lettering, and quick to send. */
const PHOTO_SIZE = 1280;

/** A picture as a JPEG small enough to send. Null when the browser cannot make one. */
async function toPhoto(source: CanvasImageSource, width: number, height: number): Promise<Blob | null> {
  if (!width || !height) return null;
  const scale = Math.min(1, PHOTO_SIZE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d")?.drawImage(source, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.85, 0.6, 0.4]) {
    const photo = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!photo || photo.size < 900_000) return photo;
  }
  return null;
}

/** The five small digits beside a barcode just read from the video, or "" when there are none to be seen. */
function besideBarcode(video: HTMLVideoElement | null, points: { getX(): number; getY(): number }[]): string {
  if (!video?.videoWidth || points.length < 2) return "";
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return "";
  context.drawImage(video, 0, 0);
  const [first, last] = points.map((p) => ({ x: p.getX(), y: p.getY() }));
  return readExtraDigits(context.getImageData(0, 0, canvas.width, canvas.height), first, last) ?? "";
}

/** `onCode` returns false to say "ignored, keep reading". */
function Camera({ mode, onCode, onPhoto }: { mode: Mode; onCode: (code: string) => boolean; onPhoto: (photo: Blob | null) => void }) {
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
      const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
      // Stopping a reader empties the video, which by now may belong to the next one.
      if (cancelled) return;
      const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]]]);
      const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150, delayBetweenScanSuccess: 100 });
      let bare: { code: string; since: number } | null = null;
      try {
        const c = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } } },
          video.current!,
          (result) => {
            if (!result || sent.current) return;
            const main = result.getText();
            const extra = isIsbn(main) ? "" : besideBarcode(video.current, result.getResultPoints());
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
    <div className="flex flex-col gap-3">
      <div className={`relative w-full overflow-hidden rounded-xl bg-black md:aspect-video ${mode === "cover" ? "h-[38dvh]" : "aspect-[4/3]"}`}>
        {/* A photo is of the whole frame, so all of it shows while a cover is lined up. */}
        <video ref={video} muted playsInline className={`h-full w-full ${mode === "cover" ? "object-contain" : "object-cover"}`} />
        {state === "on" && mode === "barcode" && <div aria-hidden="true" className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-lg border-2 border-accent/80" />}
        {state !== "on" && (
          <p role="status" className="absolute inset-0 flex items-center justify-center p-6 text-center text-ink-soft">
            {state === "starting"
              ? "Starting the camera…"
              : state === "denied"
                ? `The camera is blocked for this site. Allow it in the browser's settings, or ${INSTEAD[mode]} below.`
                : `No camera is available here. You can ${INSTEAD[mode]} below.`}
          </p>
        )}
      </div>
      {state === "on" && mode === "cover" && (
        <button
          type="button"
          onClick={async () => onPhoto(await toPhoto(video.current!, video.current!.videoWidth, video.current!.videoHeight))}
          className={`${BUTTON_PRIMARY} min-h-12`}
        >
          Take photo
        </button>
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

/** `covers`: there is an AI server to read a photo of a cover. */
export function Scanner({ covers }: { covers: boolean }) {
  const [mode, setMode] = useState<Mode>("barcode");
  /** A barcode that was not recognised, kept while its cover is photographed so the two are saved together. */
  const [waiting, setWaiting] = useState<ScanResult | null>(null);
  /** The photo being read or confirmed, with an address the page can show it at. */
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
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
  // The camera keeps looking for barcodes, and must ignore them while a cover is being photographed.
  const reading = useRef<Mode>("barcode");
  const show = useCallback((r: ScanResult) => {
    setResult(r);
    setFormat(r.format);
    setPlatform(r.platform);
    setEdition(r.edition);
    setLabel(r.query || r.rawTitle || "");
    setSearch(r.query);
    setSearched(null);
    const pick = r.confirmed[0] ?? (r.clear ? r.candidates[0] : undefined);
    setChoice(pick ? { type: "title", candidate: pick } : null);
  }, []);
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
      show(r);
    });
  }, [show]);

  const fromCamera = useCallback(
    (code: string) => {
      if (reading.current === "cover") return false;
      const last = finished.current;
      if (last && Date.now() - last.at < 5000 && sameBox(code, last.code)) return false;
      lookup(code);
      return true;
    },
    [lookup],
  );

  const switchTo = (next: Mode) => {
    reading.current = next;
    setMode(next);
    setError(null);
    if (next === "barcode") setWaiting(null);
  };

  /** Sends a photo to be read. Null means the browser could not make one. */
  const readCover = (blob: Blob | null) => {
    if (!blob) {
      setError("That photo could not be used. Try another.");
      return;
    }
    const mine = ++latest.current;
    setPhoto({ blob, url: URL.createObjectURL(blob) });
    setScanning(false);
    setError(null);
    start(async () => {
      const form = new FormData();
      form.set("photo", blob, "cover.jpg");
      const r = await coverLookup(form).catch(() => ({ error: "The photo could not be sent. Check the connection and try again." }));
      if (mine !== latest.current) return;
      if ("error" in r) {
        setError(r.error);
        setScanning(true);
        setPhoto(null);
        return;
      }
      show(waiting ? { ...r, code: waiting.code, alreadyOwned: waiting.alreadyOwned } : r);
    });
  };

  const choosePhoto = async (file: File | undefined) => {
    if (!file) return;
    const picture = await createImageBitmap(file).catch(() => null);
    readCover(picture && (await toPhoto(picture, picture.width, picture.height)));
    picture?.close();
  };

  /** From a barcode nobody knows to the cover of the same box. */
  const tryCover = () => {
    setWaiting(result);
    setResult(null);
    setChoice(null);
    setScanning(true);
    switchTo("cover");
  };

  useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo.url);
  }, [photo]);

  useEffect(() => {
    if (result) firstChoice.current?.focus();
  }, [result]);

  const reset = () => {
    latest.current++;
    if (result?.code) finished.current = justDone(result.code);
    setResult(null);
    setChoice(null);
    setTyped("");
    setPhoto(null);
    setScanning(true);
    // A cover photographed for a barcode was a detour: the next one starts with its barcode again.
    switchTo(waiting ? "barcode" : mode);
  };

  const save = () => {
    if (!result || !format || !choice) return;
    start(async () => {
      const r = await saveScan({
        code: result.code,
        format,
        platform: platformFor(format, platform),
        edition,
        photo: photo?.blob,
        ...(choice.type === "title"
          ? choice.candidate.titleId
            ? { titleId: choice.candidate.titleId }
            : { candidate: choice.candidate }
          : { label }),
      }).catch(() => ({ error: "It could not be saved. Check the connection and try again." }));
      if ("error" in r) {
        setError(r.error);
        return;
      }
      setError(null);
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

  // The likely ones first, by what was scanned and not by what is picked, so that a tap moves nothing.
  const formats = [...FORMATS].sort((a, b) => Number(kindOfFormat(b) === result?.kind) - Number(kindOfFormat(a) === result?.kind));
  const owned = (choice?.type === "title" && choice.candidate.owned?.length ? choice.candidate.owned : result?.alreadyOwned) ?? [];

  const options = [...(result?.confirmed ?? []), ...(searched?.candidates ?? result?.candidates ?? [])].filter(
    (c, i, all) => all.findIndex((o) => keyOf(o) === keyOf(c)) === i,
  );

  return (
    <div className="flex flex-col gap-5">
      {covers && !result && (
        <div role="group" aria-label="What to scan" className="grid grid-cols-2 gap-1 rounded-[10px] bg-surface p-1">
          {(["barcode", "cover"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              disabled={pending}
              onClick={() => switchTo(m)}
              className={`min-h-11 rounded-lg font-medium ${mode === m ? "bg-accent text-on-accent" : "text-ink-soft"}`}
            >
              {m === "barcode" ? "Barcode" : "Cover"}
            </button>
          ))}
        </div>
      )}
      {scanning && !pending && <Camera mode={mode} onCode={fromCamera} onPhoto={readCover} />}

      {!result && !pending && mode === "cover" && (
        <label className={`${BUTTON_QUIET} cursor-pointer focus-within:outline-2 focus-within:outline-accent`}>
          Choose a photo
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              choosePhoto(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      )}

      {waiting && !result && <p className="text-sm text-muted">Photograph the front of the box. Barcode {waiting.code} will be remembered with it.</p>}

      {!result && mode === "barcode" && (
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

      {pending && !result && (
        <div className="flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- a photo held by the browser */}
          {photo && <img src={photo.url} alt="" className="h-28 rounded-lg" />}
          <p role="status" className="text-muted">{mode === "cover" ? "Reading the cover…" : "Looking it up…"}</p>
        </div>
      )}
      {error && (
        <p role="alert" className={`${CARD} border border-line-strong px-4 py-3 text-sm`}>
          {error}
        </p>
      )}

      {result && (
        <section aria-label="Confirm the scan" className={`${CARD} flex flex-col gap-4 border border-accent p-4`}>
          {result.from === "cover" && (
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- a photo held by the browser */}
              {photo && <img src={photo.url} alt="Your photo" className="h-20 rounded-md" />}
              <p className="text-[13px] text-muted">
                The cover reads “{result.rawTitle}”
                {result.code && ` · barcode ${result.code}`}
                {photo && <span className="block">Your photo is saved with the copy.</span>}
              </p>
            </div>
          )}
          {result.from === "barcode" && (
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
          )}
          {covers && result.from === "barcode" && result.confirmed.length === 0 && (
            <button type="button" onClick={tryCover} disabled={pending} className={`${BUTTON_QUIET} self-start`}>
              Photograph the cover instead
            </button>
          )}
          {owned.length > 0 && (
            <p className="text-sm text-accent">
              Already on your shelf as {owned.join(", ")}. Adding it again adds a second copy.
            </p>
          )}

          {result.comic === "needs_metron" && (
            <p className="text-sm text-muted">Single comics are looked up at Metron, which is not connected yet. Save it with just a name and match it later from the Shelf.</p>
          )}
          {result.comic === "needs_digits" && result.code && <ExtraDigits code={result.code} pending={pending} onCode={lookup} />}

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
            {result.from === "cover" && result.format && result.kind !== "board_game" && (
              <p className="text-sm text-muted">Read from the photo. Check that it matches the box.</p>
            )}
            <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
              {formats.map((f) => (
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
