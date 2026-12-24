"use client";
// One thing somebody said happened, filled in for them to check and save.
import Link from "next/link";
import { useState } from "react";
import { logPlay, logTitle } from "@/app/actions";
import type { Match } from "@/lib/happened-match";
import { PlayForm, type PlayDraft } from "./play-log";
import { Poster } from "./poster";
import { Submit } from "./submit";
import { BUTTON_PRIMARY, CARD, FIELD } from "./ui";

export type Draft = { status: "finished" | "in_progress" | "dropped"; date: string | null; rating: number | null; play: PlayDraft };

const NAMES = { finished: "Finished", in_progress: "In progress", dropped: "Gave up on it" };

export function HappenedCard({ matches, draft, members, guests, today }: { matches: Match[]; draft: Draft; members: { id: string; name: string }[]; guests: string[]; today: string }) {
  const [chosen, setChosen] = useState(matches[0].id);
  const [saved, setSaved] = useState(false);
  const match = matches.find((m) => m.id === chosen) ?? matches[0];
  const saving = (action: (form: FormData) => Promise<void>) => async (form: FormData) => {
    await action(form);
    setSaved(true);
  };

  const heading = (
    <Link href={`/title/${match.id}`} className="flex min-w-0 items-center gap-3.5">
      <Poster name={match.name} url={match.posterUrl} square={match.kind === "board_game"} sizes="56px" className="w-14" />
      <span className="min-w-0">
        <span className="block text-xl leading-tight font-extrabold tracking-tight">{match.name}</span>
        <span className="block text-sm text-muted">{match.meta}</span>
      </span>
    </Link>
  );
  if (saved) {
    return (
      <li className={`${CARD} flex flex-col gap-3 p-4`}>
        {heading}
        <p role="status" className="font-semibold text-good">
          Saved
        </p>
      </li>
    );
  }
  return (
    <li className={`${CARD} flex flex-col gap-4 p-4`}>
      {heading}
      {matches.length > 1 && (
        <label className="flex flex-col gap-1 text-sm text-muted">
          Not this one?
          <select value={chosen} onChange={(e) => setChosen(e.target.value)} className={FIELD}>
            {matches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.meta})
              </option>
            ))}
          </select>
        </label>
      )}
      {match.kind === "board_game" ? (
        <PlayForm key={match.id} titleId={match.id} members={members} guests={guests} today={today} draft={draft.play} save={saving(logPlay)} />
      ) : (
        <form key={match.id} action={saving(logTitle)} className="flex flex-col gap-4">
          <input type="hidden" name="titleId" value={match.id} />
          {match.kind === "tv" && (
            <div className="grid grid-cols-2 gap-3">
              <label className="flex min-w-0 flex-col gap-1 text-sm text-muted">
                Watched up to season
                <input name="season" type="number" inputMode="numeric" min={1} max={999} defaultValue={match.reached?.season} className={FIELD} />
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-sm text-muted">
                Episode
                <input name="episode" type="number" inputMode="numeric" min={1} max={9999} defaultValue={match.reached?.episode} className={FIELD} />
              </label>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="flex min-w-0 flex-col gap-1 text-sm text-muted">
              Status
              <select name="status" defaultValue={draft.status} className={FIELD}>
                {Object.entries(NAMES).map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-sm text-muted">
              Date
              <input name="date" type="date" defaultValue={draft.date ?? today} max={today} className={`${FIELD} min-w-0 appearance-none`} />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-sm text-muted">
            Rating (optional)
            <select name="rating" defaultValue={draft.rating ?? ""} className={FIELD}>
              <option value="">Leave it as it is</option>
              {Array.from({ length: 10 }, (_, i) => 10 - i).map((n) => (
                <option key={n} value={n}>
                  {n} / 10
                </option>
              ))}
            </select>
          </label>
          <Submit className={BUTTON_PRIMARY}>Save</Submit>
        </form>
      )}
    </li>
  );
}
