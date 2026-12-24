"use client";
// The "Log a play" form: who played, who won, when and for how long. Everyone
// at home starts at the table; guests are added by name, or with one tap once
// they have played before.
import { useState } from "react";
import { logPlay } from "@/app/actions";
import { Submit } from "./submit";
import { BUTTON_PRIMARY, BUTTON_QUIET, FIELD } from "./ui";

type Player = { key: string; userId?: string; guestName?: string; name: string; playing: boolean; won: boolean };

/** What is known about a play already. Without `players`, everyone at home was there. */
export type PlayDraft = { players?: { userId?: string; guestName?: string; won: boolean }[]; date?: string; minutes?: number };

function table(members: { id: string; name: string }[], draft: PlayDraft): Player[] {
  const home = members.map((m) => {
    const at = draft.players?.find((p) => p.userId === m.id);
    return { key: m.id, userId: m.id, name: m.name, playing: !draft.players || Boolean(at), won: at?.won ?? false };
  });
  return [...home, ...(draft.players ?? []).flatMap(({ guestName, won }) => (guestName ? [{ key: `guest:${guestName.toLowerCase()}`, guestName, name: guestName, playing: true, won }] : []))];
}

export function PlayForm({
  titleId,
  members,
  guests,
  today,
  draft = {},
  save = logPlay,
}: {
  titleId: string;
  members: { id: string; name: string }[];
  guests: string[];
  today: string;
  draft?: PlayDraft;
  save?: (form: FormData) => Promise<void>;
}) {
  const [players, setPlayers] = useState<Player[]>(() => table(members, draft));
  const [guest, setGuest] = useState("");
  const change = (key: string, patch: Partial<Player>) => setPlayers((all) => all.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const addGuest = (raw: string) => {
    const name = raw.trim().replace(/\s+/g, " ").slice(0, 60);
    const key = `guest:${name.toLowerCase()}`;
    if (!name) return;
    setPlayers((all) => (all.some((p) => p.key === key) ? all.map((p) => (p.key === key ? { ...p, playing: true } : p)) : [...all, { key, guestName: name, name, playing: true, won: false }]));
    setGuest("");
  };
  const atTable = players.filter((p) => p.playing);
  const recent = guests.filter((g) => !players.some((p) => p.key === `guest:${g.toLowerCase()}`));

  return (
    <form action={save} className="flex flex-col gap-5">
      <input type="hidden" name="titleId" value={titleId} />
      <input type="hidden" name="players" value={JSON.stringify(atTable.map(({ userId, guestName, won }) => ({ userId, guestName, won })))} />

      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-2 text-sm text-muted">Who played, and who won</legend>
        <ul className="flex flex-col gap-2">
          {players.map((p) => (
            <li key={p.key} className="flex gap-2">
              <button
                type="button"
                aria-pressed={p.playing}
                onClick={() => change(p.key, { playing: !p.playing, won: false })}
                className={`min-h-12 min-w-0 flex-1 truncate rounded-md border px-4 text-left font-medium ${p.playing ? "border-accent text-ink" : "border-line-strong text-muted line-through"}`}
              >
                {p.name}
              </button>
              <button
                type="button"
                aria-pressed={p.won}
                aria-label={`${p.name} won`}
                disabled={!p.playing}
                onClick={() => change(p.key, { won: !p.won })}
                className={`min-h-12 w-20 shrink-0 rounded-md border font-semibold disabled:opacity-40 ${p.won ? "border-accent bg-accent text-on-accent" : "border-line-strong text-muted"}`}
              >
                Won
              </button>
            </li>
          ))}
        </ul>
        {recent.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {recent.map((g) => (
              <button key={g} type="button" onClick={() => addGuest(g)} className="inline-flex min-h-11 items-center rounded-md bg-raised px-4 font-semibold">
                + {g}
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <input
            aria-label="Add a guest"
            value={guest}
            onChange={(e) => setGuest(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              addGuest(guest);
            }}
            maxLength={60}
            enterKeyHint="done"
            autoComplete="off"
            placeholder="Add a guest"
            className={FIELD}
          />
          <button type="button" onClick={() => addGuest(guest)} className={`${BUTTON_QUIET} shrink-0`}>
            Add
          </button>
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <label className="flex min-w-0 flex-col gap-1 text-sm text-muted">
          Date
          <input name="date" type="date" required defaultValue={draft.date ?? today} max={today} className={`${FIELD} min-w-0 appearance-none`} />
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm text-muted">
          Minutes (optional)
          <input name="minutes" type="number" inputMode="numeric" min={1} max={2880} defaultValue={draft.minutes} className={FIELD} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm text-muted">
        Note (optional)
        <input name="notes" maxLength={500} placeholder="Scores, house rules, a close finish…" className={FIELD} />
      </label>
      <Submit className={BUTTON_PRIMARY}>Save play</Submit>
    </form>
  );
}
