"use client";
// Adds a shelf from photos of its spines. The AI server reads the photo, each
// title it read is looked up in turn, and nothing is added until the list has
// been checked.
import { useRef, useState } from "react";
import { findSpine, saveScan, shelfLookup } from "@/app/scan-actions";
import type { Format } from "@/lib/barcode";
import type { Candidate } from "@/lib/barcode-lookup";
import { parseCover, type CoverReading } from "@/lib/cover";
import { copyLabel, FORMAT_LABELS, FORMATS_BY_KIND, PHYSICAL_FORMATS } from "@/lib/labels";
import type { ShelfReading } from "@/lib/shelf-photo";
import { fileToPhoto } from "@/lib/shrink-photo";
import { Poster } from "./poster";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, FIELD } from "./ui";

/** Larger than a cover's photo: a dozen spines share this one. */
const PHOTO_SIZE = 2200;

type Row = { id: number; read: CoverReading; candidates: Candidate[]; pick: number; format: Format | ""; on: boolean; state: "looking" | "found" | "none" | "saving" | "saved" | "failed" };

const formatsFor = (kind: CoverReading["kind"]) => FORMATS_BY_KIND[kind].filter((f) => PHYSICAL_FORMATS.has(f)) as Format[];

export function ShelfPhoto() {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** What a disc or book is when its spine does not say. */
  const [usual, setUsual] = useState<Format | "">("");
  const next = useRef(0);
  const change = (id: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const read = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy("Reading the spines…");
    try {
      const photo = await fileToPhoto(file, PHOTO_SIZE);
      if (!photo) return setError("That photo could not be used. Try another.");
      const form = new FormData();
      form.set("photo", photo, "shelf.jpg");
      const spines = await shelfLookup(form);
      if ("error" in spines) return setError(spines.error);
      const fresh = spines.flatMap((spine): [ShelfReading, Row][] => {
        const cover = parseCover(JSON.stringify(spine));
        return cover && cover !== "nothing" ? [[spine, { id: next.current++, read: cover, candidates: [], pick: 0, format: cover.format ?? "", on: false, state: "looking" }]] : [];
      });
      setRows((all) => [...fresh.map(([, row]) => row), ...all]);
      for (const [i, [spine, row]] of fresh.entries()) {
        setBusy(`Looking up ${i + 1} of ${fresh.length}…`);
        const found = await findSpine(spine).catch(() => ({ candidates: [], clear: false, failed: true }));
        // Only a plain match that is not on the shelf yet is ticked beforehand.
        change(row.id, { candidates: found.candidates, on: found.clear && !found.candidates[0]?.owned?.length, state: found.candidates.length ? "found" : found.failed ? "failed" : "none" });
      }
    } catch (e) {
      console.error(e);
      setError("The photo could not be sent. Check the connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  const formatOf = (r: Row): Format | "" => r.format || (usual && formatsFor(r.candidates[r.pick]?.kind ?? r.read.kind).includes(usual) ? usual : "");
  const wanted = rows.filter((r) => r.on && r.state === "found");
  const lacking = wanted.filter((r) => !formatOf(r));
  const save = async () => {
    setError(null);
    for (const [i, row] of wanted.entries()) {
      setBusy(`Adding ${i + 1} of ${wanted.length}…`);
      change(row.id, { state: "saving" });
      const c = row.candidates[row.pick];
      const saved = await saveScan({ code: null, format: formatOf(row), platform: row.read.platform, ...(c.titleId ? { titleId: c.titleId } : { candidate: c }) }).catch(() => ({ error: "It could not be saved. Check the connection and try again." }));
      if ("error" in saved) {
        change(row.id, { state: "found" });
        setError(saved.error);
        break;
      }
      change(row.id, { state: "saved" });
    }
    setBusy(null);
  };

  return (
    <div className="flex flex-col gap-5">
      <label className={`${BUTTON_PRIMARY} min-h-12 cursor-pointer focus-within:outline-2 focus-within:outline-accent ${busy ? "pointer-events-none opacity-60" : ""}`}>
        {rows.length ? "Add another photo" : "Take or choose a photo"}
        <input
          type="file"
          accept="image/*"
          disabled={Boolean(busy)}
          className="sr-only"
          onChange={(e) => {
            read(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      <p role="status" className="text-muted empty:hidden">
        {busy}
      </p>
      {error && (
        <p role="alert" className={`${CARD} border border-line-strong px-4 py-3`}>
          {error}
        </p>
      )}

      {rows.length > 0 && (
        <>
          <label className="flex flex-col gap-1 text-sm text-muted">
            When a spine does not show its format, it is
            <select value={usual} onChange={(e) => setUsual(e.target.value as Format | "")} className={FIELD}>
              <option value="">Not decided</option>
              {[...PHYSICAL_FORMATS].map((f) => (
                <option key={f} value={f}>
                  {FORMAT_LABELS[f]}
                </option>
              ))}
            </select>
          </label>
          <ul className="divide-y divide-line border-y border-line">
            {rows.map((r) => {
              const c = r.candidates[r.pick];
              const format = formatOf(r);
              return (
                <li key={r.id} className="flex flex-col gap-2 py-3">
                  <label className="flex min-h-14 items-center gap-3">
                    <input
                      type="checkbox"
                      checked={r.on || r.state === "saved"}
                      disabled={r.state !== "found" || Boolean(busy)}
                      onChange={(e) => change(r.id, { on: e.target.checked })}
                      className="size-6 shrink-0 accent-(--color-accent)"
                    />
                    <Poster name={c?.name ?? r.read.title} url={c?.posterUrl ?? null} sizes="40px" className="w-10" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{c ? `${c.name}${c.year ? ` (${c.year})` : ""}` : r.read.title}</span>
                      <span className="block text-sm text-muted">
                        {r.state === "looking"
                          ? "Looking it up…"
                          : r.state === "saved"
                            ? "On your shelf"
                            : r.state === "saving"
                              ? "Adding…"
                              : r.state === "failed"
                                ? "The search could not be reached"
                                : r.state === "none"
                                  ? "Nothing found by that name"
                                  : [c.by, c.owned?.length ? `Already have it: ${c.owned.join(", ")}` : `Spine reads “${r.read.title}”`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </label>
                  {r.state === "found" && r.on && (
                    <div className="grid grid-cols-2 gap-2">
                      <select aria-label={`Which title ${r.read.title} is`} value={r.pick} onChange={(e) => change(r.id, { pick: Number(e.target.value) })} className={`${FIELD} min-w-0`}>
                        {r.candidates.map((o, i) => (
                          <option key={`${o.kind}${o.sourceId}`} value={i}>
                            {o.name}
                            {o.year ? ` (${o.year})` : ""}
                          </option>
                        ))}
                      </select>
                      <select aria-label={`The format of ${r.read.title}`} value={format} onChange={(e) => change(r.id, { format: e.target.value as Format })} className={`${FIELD} min-w-0`}>
                        <option value="">Format?</option>
                        {formatsFor(c.kind).map((f) => (
                          <option key={f} value={f}>
                            {f === format ? copyLabel({ format: f, platform: r.read.platform }) : FORMAT_LABELS[f]}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] flex flex-col gap-1 bg-ground py-2 md:bottom-0">
            <button type="button" onClick={save} disabled={Boolean(busy) || wanted.length === 0 || lacking.length > 0} className={`${wanted.length ? BUTTON_PRIMARY : BUTTON_QUIET} min-h-12 disabled:opacity-50`}>
              Add {wanted.length} to the shelf
            </button>
            {lacking.length > 0 && !busy && <p className="text-sm text-muted">{lacking.length === 1 ? "One still needs" : `${lacking.length} still need`} a format.</p>}
          </div>
        </>
      )}
    </div>
  );
}
