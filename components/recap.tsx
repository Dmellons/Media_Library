"use client";
// "Where were we?" on a show in progress.
import { useState } from "react";
import { recapShow } from "@/app/ai-actions";
import type { Recap } from "@/lib/recap";

export function RecapButton({ titleId }: { titleId: string }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Recap | { error: string } | null>(null);
  const ask = async () => {
    setBusy(true);
    setSaid(await recapShow(titleId).catch(() => ({ error: "The app could not be reached. Try again." })));
    setBusy(false);
  };
  if (said && "recap" in said) {
    return (
      <div role="status" className="flex max-w-prose flex-col gap-2 border-t border-line pt-3">
        <h3 className="text-[15px] font-bold text-muted">Where you were</h3>
        <p>{said.recap}</p>
        {said.last && <p className="text-ink-soft">{said.last}</p>}
        <p className="text-sm text-muted">Written by your AI server from the descriptions of episodes you have watched.</p>
      </div>
    );
  }
  return (
    <div>
      <button type="button" disabled={busy} onClick={ask} className="min-h-11 text-sm text-muted underline">
        {busy ? "Looking back…" : "Where were we?"}
      </button>
      {said && (
        <p role="alert" className="text-sm text-ink-soft">
          {said.error}
        </p>
      )}
    </div>
  );
}
