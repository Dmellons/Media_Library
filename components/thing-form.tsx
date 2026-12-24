"use client";
// Adding or changing a thing. A photo of it, or of the label with its serial
// number, can fill in the first few fields and is kept with it.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { addPhoto, readLabel, saveThing } from "@/app/shelf-actions";
import type { OwnedDetails } from "@/lib/owned";
import { fileToPhoto } from "@/lib/shrink-photo";
import { OwnedFields } from "./owned-fields";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, FIELD } from "./ui";

export type ThingValues = Partial<OwnedDetails> & { id?: string; category?: string; name?: string; make?: string | null; model?: string | null; serial?: string | null; year?: number | null; value?: string | null };
type Photo = { blob: Blob; url: string };

const READ = ["category", "make", "model", "serial", "year"] as const;

export function ThingForm({ thing = {}, categories, reads, today }: { thing?: ThingValues; categories: string[]; /** There is an AI server to read a photo. */ reads: boolean; today: string }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filled, setFilled] = useState<string | null>(null);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const take = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setFilled(null);
    setBusy(reads ? "Reading the photo…" : "Adding the photo…");
    try {
      const blob = await fileToPhoto(file);
      if (!blob) return setError("That photo could not be used. Try another.");
      const url = URL.createObjectURL(blob);
      urls.current.push(url);
      setPhotos((all) => [...all, { blob, url }]);
      if (!reads) return;
      const data = new FormData();
      data.set("photo", blob, "thing.jpg");
      const read = await readLabel(data);
      if ("error" in read) return setError(read.error);
      const done: string[] = [];
      for (const name of READ) {
        const field = form.current?.elements.namedItem(name);
        // What somebody typed stands.
        if (!(field instanceof HTMLInputElement) || field.value || !read[name]) continue;
        field.value = String(read[name]);
        done.push(name === "serial" ? "serial number" : name);
      }
      setFilled(done.length ? `Filled in the ${done.join(", ")}. Check ${done.includes("serial number") ? "them, the serial number above all" : "them"}.` : "It showed nothing that was not filled in already.");
    } catch (e) {
      console.error(e);
      setError("The photo could not be read. Check the connection, or type it in.");
    } finally {
      setBusy(null);
    }
  };

  const save = async (data: FormData) => {
    setError(null);
    setBusy("Saving…");
    const saved = await saveThing(data).catch(() => ({ error: "It could not be saved. Check the connection and try again." }));
    if ("error" in saved) {
      setBusy(null);
      return setError(saved.error);
    }
    let lost = 0;
    for (const { blob } of photos) {
      const one = new FormData();
      one.set("thingId", saved.id);
      one.set("photo", blob, "thing.jpg");
      const kept = await addPhoto(one).catch(() => ({ error: "" }));
      if ("error" in kept) lost++;
    }
    router.push(`/things/${saved.id}${lost ? "?photos=lost" : ""}`);
  };

  const label = "flex min-w-0 flex-col gap-1 text-sm text-muted";
  return (
    <form
      ref={form}
      // Not `action`, which would empty the form when saving fails.
      onSubmit={(e) => {
        e.preventDefault();
        save(new FormData(e.currentTarget));
      }}
      className="flex flex-col gap-4"
    >
      {thing.id && <input type="hidden" name="thingId" value={thing.id} />}
      {!thing.id && (
        <div className={`${CARD} flex flex-col items-start gap-3 p-4`}>
          <label className={`${BUTTON_QUIET} cursor-pointer focus-within:outline-2 focus-within:outline-accent ${busy ? "pointer-events-none opacity-60" : ""}`}>
            {photos.length ? "Add another photo" : reads ? "Fill in from a photo" : "Add a photo"}
            <input
              type="file"
              accept="image/*"
              disabled={Boolean(busy)}
              className="sr-only"
              onChange={(e) => {
                take(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          {reads && <p className="text-sm text-muted">The headstock, or the label with the serial number, works best. Photos are saved with it.</p>}
          <div className="flex flex-wrap gap-2 empty:hidden">
            {photos.map((p) => (
              // eslint-disable-next-line @next/next/no-img-element -- a photo held by the browser
              <img key={p.url} src={p.url} alt="Your photo" className="h-24 rounded-md" />
            ))}
          </div>
          <p role="status" className="empty:hidden">
            {busy ?? filled}
          </p>
        </div>
      )}
      <label className={label}>
        What it is
        <input name="category" required maxLength={40} list="categories" defaultValue={thing.category ?? ""} placeholder="Guitar" className={FIELD} />
        <datalist id="categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          Make
          <input name="make" maxLength={80} defaultValue={thing.make ?? ""} className={FIELD} />
        </label>
        <label className={label}>
          Model
          <input name="model" maxLength={120} defaultValue={thing.model ?? ""} className={FIELD} />
        </label>
        <label className={label}>
          Serial number
          <input name="serial" maxLength={80} autoComplete="off" autoCapitalize="characters" spellCheck={false} defaultValue={thing.serial ?? ""} className={FIELD} />
        </label>
        <label className={label}>
          Year
          <input name="year" inputMode="numeric" pattern="\d{4}" maxLength={4} defaultValue={thing.year ?? ""} className={FIELD} />
        </label>
      </div>
      <label className={label}>
        What you call it (optional)
        <input name="name" maxLength={120} defaultValue={thing.name ?? ""} placeholder="The make and model, if left empty" className={FIELD} />
      </label>
      <label className={label}>
        What it would cost to replace
        <input name="value" inputMode="decimal" maxLength={20} defaultValue={thing.value ?? ""} className={FIELD} />
      </label>
      <OwnedFields of={thing} today={today} />
      {error && (
        <p role="alert" className={`${CARD} border border-line-strong px-4 py-3`}>
          {error}
        </p>
      )}
      <button disabled={Boolean(busy)} className={`${BUTTON_PRIMARY} min-h-12 disabled:opacity-60`}>
        {busy === "Saving…" ? busy : "Save"}
      </button>
    </form>
  );
}
