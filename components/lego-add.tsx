"use client";
// Adding Lego sets: by the number on the box, by name, or from a photo of the
// box. The scan screen shows LegoMatch too, when what was scanned is a set.
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { addLego, legoSearch, unaddLego } from "@/app/lego-actions";
import { legoBoxLookup } from "@/app/scan-actions";
import { boxNumber, piecesLabel, readSetNumber, type LegoFound } from "@/lib/lego";
import { fileToPhoto } from "@/lib/shrink-photo";
import { ByRebrickable, SetPicture } from "./lego";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, FIELD } from "./ui";

type Added = { id: string; name: string };

/** Asks which set it is and adds it. `photo` is kept with the set, and `code` is the barcode it was scanned by. */
export function LegoMatch({ found, photo, code, onAdded }: { found: LegoFound; photo?: Blob | null; code?: string | null; onAdded: (set: Added) => void }) {
  const [latest, setLatest] = useState(found);
  const [picked, setPicked] = useState<string | null>(found.clear ? found.sets[0].setNum : null);
  const [text, setText] = useState(found.query);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const pick = latest.sets.find((s) => s.setNum === picked);

  const search = () =>
    start(async () => {
      const r = await legoSearch(text).catch(() => null);
      if (!r) return setError("It could not be looked up. Check the connection and try again.");
      setError(null);
      setLatest(r);
      setPicked(r.clear ? r.sets[0].setNum : null);
    });
  const add = () =>
    start(async () => {
      if (!pick) return;
      const r = await addLego({ setNum: pick.setNum, photo, code }).catch(() => ({ error: "It could not be saved. Check the connection and try again." }));
      if ("error" in r) setError(r.error);
      else onAdded(r);
    });

  return (
    <div className="flex flex-col gap-3">
      {latest.sets.length > 0 && (
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="mb-2 font-semibold">{latest.clear ? "Is this the set?" : "Which set is it?"}</legend>
          {latest.sets.map((s) => (
            <button
              key={s.setNum}
              type="button"
              aria-pressed={s.setNum === picked}
              onClick={() => setPicked(s.setNum)}
              className={`flex min-h-20 items-center gap-3 rounded-md border p-2 text-left ${s.setNum === picked ? "border-accent bg-raised" : "border-line-strong"}`}
            >
              <SetPicture set={s} className="size-20" />
              <span className="min-w-0">
                <span className="block font-semibold">{s.name}</span>
                <span className="block text-sm text-muted">{[boxNumber(s.setNum), s.year, s.pieces > 0 && piecesLabel(s.pieces)].filter(Boolean).join(" · ")}</span>
                {s.theme && <span className="block text-sm text-muted">{s.theme}</span>}
                {s.owned > 0 && <span className="block text-sm text-accent">{s.owned === 1 ? "You have it already" : `You have ${s.owned} of it already`}</span>}
              </span>
            </button>
          ))}
        </fieldset>
      )}
      {latest.sets.length === 0 && (
        <p role="alert" className="text-muted">
          {latest.failed ? "The list of sets could not be read just now. Try again in a few minutes, or add it by hand." : `No set found for “${latest.query}”. Check the number, or search for its name.`}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) search();
        }}
        className="flex gap-2"
      >
        <label htmlFor="lego-again" className="sr-only">
          Set number or name
        </label>
        <input id="lego-again" value={text} onChange={(e) => setText(e.target.value)} maxLength={100} autoComplete="off" enterKeyHint="search" className={FIELD} />
        <button disabled={pending} className={`${BUTTON_QUIET} shrink-0`}>
          Search
        </button>
      </form>
      <Link href={`/things/new?${new URLSearchParams({ category: "Lego", make: "LEGO", model: readSetNumber(latest.query) ?? "" })}`} className="inline-flex min-h-11 items-center self-start text-sm text-muted underline">
        It is not on the list: add it by hand
      </Link>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      <button type="button" onClick={add} disabled={pending || !pick} className={`${BUTTON_PRIMARY} min-h-12 disabled:opacity-50`}>
        {pending ? "One moment…" : pick?.owned ? "Add another" : "Add to your Lego"}
      </button>
    </div>
  );
}

/** `reads`: there is an AI server to read a photo of a box. */
export function LegoAdd({ reads }: { reads: boolean }) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<LegoFound | null>(null);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Added[]>([]);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo.url);
  }, [photo]);

  const run = async (doing: string, job: () => Promise<LegoFound | { error: string }>) => {
    setBusy(doing);
    setError(null);
    setFound(null);
    const r = await job().catch(() => ({ error: "It could not be sent. Check the connection and try again." }));
    setBusy(null);
    if ("error" in r) {
      setPhoto(null);
      setError(r.error);
    } else setFound(r);
  };
  const readPhoto = (file: File | undefined) => {
    if (!file) return;
    run("Reading the box…", async () => {
      const blob = await fileToPhoto(file);
      if (!blob) return { error: "That photo could not be used. Try another." };
      setPhoto({ blob, url: URL.createObjectURL(blob) });
      const form = new FormData();
      form.set("photo", blob, "box.jpg");
      return legoBoxLookup(form);
    });
  };
  const next = () => {
    setFound(null);
    setPhoto(null);
    setText("");
  };

  return (
    <div className="flex flex-col gap-5">
      {!found && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) run("Looking it up…", () => legoSearch(text));
            }}
            className="flex flex-col gap-2"
          >
            <label htmlFor="lego-number" className="font-semibold">
              Set number or name
            </label>
            <div className="flex gap-2">
              <input ref={field} id="lego-number" value={text} onChange={(e) => setText(e.target.value)} maxLength={100} autoComplete="off" enterKeyHint="search" placeholder="75192" className={FIELD} />
              <button disabled={Boolean(busy)} className={`${BUTTON_PRIMARY} shrink-0 disabled:opacity-60`}>
                Look up
              </button>
            </div>
            <p className="text-sm text-muted">The number is on the front of the box and on the first page of the instructions.</p>
          </form>
          {reads && (
            <div className="flex flex-col gap-2">
              <label className={`${BUTTON_QUIET} min-h-12 cursor-pointer focus-within:outline-2 focus-within:outline-accent ${busy ? "pointer-events-none opacity-60" : ""}`}>
                Take a photo of the box
                <input
                  type="file"
                  accept="image/*"
                  disabled={Boolean(busy)}
                  className="sr-only"
                  onChange={(e) => {
                    readPhoto(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              <p className="text-sm text-muted">Fill the frame with the front, with the set number in view. The photo is saved with the set.</p>
            </div>
          )}
        </>
      )}
      {(busy || (found && photo)) && (
        <div className="flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- a photo held by the browser */}
          {photo && <img src={photo.url} alt="Your photo" className="h-28 rounded-md" />}
          <p role="status" className="text-muted">
            {busy ?? "Your photo is saved with the set."}
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className={`${CARD} border border-line-strong px-4 py-3`}>
          {error}
        </p>
      )}
      {found && (
        <section aria-label="Confirm the set" className={`${CARD} flex flex-col gap-3 border border-accent p-4`}>
          <LegoMatch
            found={found}
            photo={photo?.blob}
            onAdded={(set) => {
              setAdded((all) => [set, ...all]);
              next();
              // Ready for the next number, once the field is back.
              setTimeout(() => field.current?.focus(), 0);
            }}
          />
          <button type="button" onClick={next} className="min-h-11 text-muted underline">
            Cancel
          </button>
        </section>
      )}
      {added.length > 0 && (
        <section aria-label="Added just now" className="flex flex-col gap-2">
          <h2 className="text-lg font-bold">Added just now · {added.length}</h2>
          <ul className="divide-y divide-line border-b border-line">
            {added.map((a) => (
              <li key={a.id} className="flex items-center gap-4">
                <Link href={`/things/${a.id}`} className="flex min-h-11 min-w-0 flex-1 items-center">
                  <span className="truncate">{a.name}</span>
                </Link>
                <button
                  type="button"
                  aria-label={`Remove ${a.name}`}
                  onClick={() => {
                    setAdded((all) => all.filter((b) => b !== a));
                    unaddLego(a.id);
                  }}
                  className="min-h-11 shrink-0 px-2 text-sm text-muted underline"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ByRebrickable />
    </div>
  );
}
