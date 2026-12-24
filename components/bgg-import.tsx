"use client";
// Bringing games and plays over from BoardGameGeek: say who you are there, look
// the list over, then add it. Nothing is saved before the Add button.
import { useState } from "react";
import { addFromBgg, addPlaysFromBgg, findOnBgg } from "@/app/bgg-actions";
import type { BggCollection } from "@/lib/bgg-import";
import { Poster } from "./poster";
import { BUTTON_PRIMARY, CARD, FIELD } from "./ui";

/** Games read in one go at BoardGameGeek. */
const BATCH = 20;

export function BggImport({ username }: { username: string | null }) {
  const [found, setFound] = useState<BggCollection | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [withPlays, setWithPlays] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<string | null>(null);

  const find = async (form: FormData) => {
    setError(null);
    setReport(null);
    setFound(null);
    setBusy("Asking BoardGameGeek. This can take half a minute…");
    const answer = await findOnBgg(String(form.get("username") ?? "")).catch(() => ({ error: "The app could not be reached. Try again." }));
    setBusy(null);
    if ("error" in answer) return setError(answer.error);
    setSkipped(new Set());
    setFound(answer);
  };

  const fresh = found?.games.filter((g) => !g.owned) ?? [];
  const chosen = fresh.filter((g) => !skipped.has(g.sourceId));

  const add = async () => {
    if (!found) return;
    setError(null);
    let games = 0;
    let plays = 0;
    let unknown = 0;
    const failed = (message: string) => {
      setBusy(null);
      setError(message);
    };
    try {
      for (let i = 0; i < chosen.length; i += BATCH) {
        setBusy(`Adding games: ${i} of ${chosen.length}…`);
        const batch = chosen.slice(i, i + BATCH).map((g) => g.sourceId);
        const answer = await addFromBgg(batch);
        if ("error" in answer) return failed(answer.error);
        games += answer.added;
        unknown += answer.unknown;
        setFound((now) => now && { ...now, games: now.games.map((g) => (batch.includes(g.sourceId) ? { ...g, owned: true } : g)) });
      }
      for (let page = 1, more = withPlays && found.plays > 0; more; page++) {
        setBusy(`Adding plays: ${Math.min((page - 1) * 100, found.plays)} of ${found.plays} looked at…`);
        const answer = await addPlaysFromBgg(page);
        if ("error" in answer) return failed(answer.error);
        plays += answer.added;
        more = answer.more;
      }
    } catch {
      return failed("The app could not be reached. Press Add again: nothing is added twice.");
    }
    setBusy(null);
    setReport(
      [`Added ${games} ${games === 1 ? "game" : "games"}`, withPlays && ` and ${plays} ${plays === 1 ? "play" : "plays"}`, ".", unknown > 0 && ` BoardGameGeek had no details for ${unknown}.`]
        .filter(Boolean)
        .join(""),
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <form
        onSubmit={(e) => {
          // Not `action`, which would empty the box: the name is still wanted if it was mistyped.
          e.preventDefault();
          void find(new FormData(e.currentTarget));
        }}
        className="flex flex-col gap-2"
      >
        <label htmlFor="bgg-name" className="text-sm text-muted">
          Your name on BoardGameGeek
        </label>
        <div className="flex gap-2">
          <input id="bgg-name" name="username" required maxLength={40} defaultValue={username ?? ""} autoCapitalize="off" autoCorrect="off" spellCheck={false} className={FIELD} />
          <button disabled={busy !== null} className={`${BUTTON_PRIMARY} shrink-0`}>
            Find
          </button>
        </div>
        <p className="text-sm text-muted">Only that name is sent. It finds the games you marked as owned there, and your recorded plays.</p>
      </form>

      {busy && (
        <p role="status" className="text-ink-soft">
          {busy}
        </p>
      )}
      {error && (
        <p role="alert" className={`${CARD} border border-line-strong px-4 py-3`}>
          {error}
        </p>
      )}
      {report && (
        <p role="status" className="font-semibold text-good">
          {report}
        </p>
      )}

      {found && !busy && (
        <>
          <p className="text-ink-soft">
            {found.games.length === 0
              ? "No games are marked as owned there."
              : fresh.length === 0
                ? `All ${found.games.length} games are on your shelf.`
                : `${fresh.length} of ${found.games.length} games are not on your shelf yet.`}{" "}
            {found.plays > 0 && `${found.plays} recorded plays.`}
          </p>
          {fresh.length > 0 && (
            <ul className="divide-y divide-line border-y border-line">
              {fresh.map((g) => (
                <li key={g.sourceId}>
                  <label className="flex min-h-14 items-center gap-3 py-2">
                    <input
                      type="checkbox"
                      checked={!skipped.has(g.sourceId)}
                      onChange={(e) => {
                        const next = new Set(skipped);
                        if (e.target.checked) next.delete(g.sourceId);
                        else next.add(g.sourceId);
                        setSkipped(next);
                      }}
                      className="size-6 shrink-0 accent-accent"
                    />
                    <Poster name={g.name} url={g.posterUrl} square sizes="44px" className="w-11" />
                    <span className="min-w-0 flex-1 font-semibold break-words">
                      {g.name} {g.year && <span className="font-normal text-muted">({g.year})</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {found.plays > 0 && (
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" checked={withPlays} onChange={(e) => setWithPlays(e.target.checked)} className="size-6 accent-accent" />
              Bring in the plays too
            </label>
          )}
          {(chosen.length > 0 || (withPlays && found.plays > 0)) && !report && (
            <button type="button" onClick={add} className={`${BUTTON_PRIMARY} self-start`}>
              {[chosen.length > 0 && `${chosen.length} ${chosen.length === 1 ? "game" : "games"}`, withPlays && found.plays > 0 && "plays"].filter(Boolean).join(" and ").replace(/^/, "Add ")}
            </button>
          )}
        </>
      )}
    </div>
  );
}
