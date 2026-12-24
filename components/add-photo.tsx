"use client";
// Takes or chooses a photo of something the household owns, and keeps it.
import { useState } from "react";
import { addPhoto } from "@/app/shelf-actions";
import { fileToPhoto } from "@/lib/shrink-photo";
import { BUTTON_QUIET } from "./ui";

export function AddPhoto({ of }: { of: { copyId: string } | { thingId: string } }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    const photo = await fileToPhoto(file);
    const form = new FormData();
    for (const [name, id] of Object.entries(of)) form.set(name, id);
    if (photo) form.set("photo", photo, "photo.jpg");
    const saved = photo ? await addPhoto(form).catch(() => ({ error: "The photo could not be sent. Check the connection and try again." })) : { error: "That photo could not be used. Try another." };
    if ("error" in saved) setError(saved.error);
    setBusy(false);
  };
  return (
    <div className="flex flex-col items-start gap-2">
      <label className={`${BUTTON_QUIET} cursor-pointer focus-within:outline-2 focus-within:outline-accent ${busy ? "pointer-events-none opacity-60" : ""}`}>
        {busy ? "Saving the photo…" : "Add a photo"}
        <input
          type="file"
          accept="image/*"
          disabled={busy}
          className="sr-only"
          onChange={(e) => {
            add(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
