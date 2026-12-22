"use client";
// Importing games: choose where they are, say whose they are or paste a list,
// look the matches over, then add them all at once. Nothing is saved before
// the Add button. Games the app is unsure of come first and are never added
// unless the person picks which game each one is.
import { useEffect, useMemo, useRef, useState } from "react";
import { addGames, findListed, findPlayStation, findSteam, matchNames, type Found } from "@/app/import-actions";
import type { FoundGame, ImportPick, OwnedCopy } from "@/lib/game-import";
import { normalizeGameName, withoutConsoles, type GameChoice } from "@/lib/game-names";
import { copyLabel } from "@/lib/labels";
import { Poster } from "./poster";
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, FIELD } from "./ui";

type Source = "steam" | "playstation" | "xbox" | "shelf";
const SOURCES: [Source, string][] = [
  ["steam", "Steam"],
  ["playstation", "PlayStation"],
  ["xbox", "Xbox"],
  ["shelf", "On my shelf"],
];
const CONSOLES: [string, string | null][] = [
  ["PS5", "PS5"],
  ["PS4", "PS4"],
  ["Xbox Series X", "Xbox Series X"],
  ["Xbox One", "Xbox One"],
  ["Switch 2", "Switch 2"],
  ["Switch", "Switch"],
  ["Another console", null],
];

type Row = FoundGame & { id: number; ticked: boolean; owned: boolean };
type Report = { added: number; already: number };

/** Names looked up in one call, and games added in one call. */
const LOOKUP = 8;
const ADD = 50;

const pill = (on: boolean) =>
  `inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 font-medium whitespace-nowrap ${on ? "border-accent bg-accent text-on-accent" : "border-line-strong"}`;

/** True when the household has this game in this form. A copy with no console noted could be it, so it counts. */
function isOwned(game: Pick<FoundGame, "name" | "match" | "format" | "platform">, copies: OwnedCopy[]): boolean {
  const names = new Set([normalizeGameName(withoutConsoles(game.name)), game.match ? normalizeGameName(game.match.name) : ""]);
  return copies.some(
    (c) =>
      c.format === game.format &&
      (c.platform === game.platform || c.platform === null) &&
      // With both ids known they decide; "Doom" and "Doom" are different games.
      (game.match && c.sourceId ? c.sourceId === game.match.sourceId : names.has(normalizeGameName(c.name))),
  );
}

export function GameImport({ steamId }: { steamId: string | null }) {
  const [source, setSource] = useState<Source>("steam");
  const [profile, setProfile] = useState(steamId ?? "");
  const [code, setCode] = useState("");
  const [list, setList] = useState("");
  const [platform, setPlatform] = useState<string | null>("PS5");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [copies, setCopies] = useState<OwnedCopy[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Leaving the list, or the page, stops the lookups still to come.
  const run = useRef(0);
  useEffect(() => () => void run.current++, []);

  const settle = (g: FoundGame, id: number, owned: OwnedCopy[]): Row => {
    const has = isOwned(g, owned);
    return { ...g, id, owned: has, ticked: Boolean(g.match) && !has && !g.subscription };
  };

  async function find() {
    const mine = ++run.current;
    setError(null);
    setReport(null);
    setBusy("Reading your games…");
    try {
      const result: Found =
        source === "steam" ? await findSteam(profile) : source === "playstation" ? await findPlayStation(code) : await findListed(list, source === "xbox" ? "xbox" : "game_disc", source === "shelf" ? platform : null);
      if (mine !== run.current) return;
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setCode("");
      setCopies(result.owned);
      const all = result.games.map((g, i) => settle(g, i, result.owned));
      setRows(all);
      requestAnimationFrame(() => heading.current?.focus());

      const todo = all.filter((r) => !r.searched && !r.owned);
      let failed = 0;
      for (let i = 0; i < todo.length; i += LOOKUP) {
        setBusy(`Matching ${i} of ${todo.length}…`);
        const batch = todo.slice(i, i + LOOKUP);
        const answers = await matchNames(batch.map(({ name, format, platform: on }) => ({ name, format, platform: on }))).catch(() => batch.map(() => null));
        if (mine !== run.current) return;
        failed += answers.filter((a) => a === null).length;
        const byId = new Map(batch.map((r, n) => [r.id, answers[n]]));
        setRows((now) => now!.map((r) => (byId.has(r.id) ? { ...settle({ ...r, ...(byId.get(r.id) ?? {}), searched: true }, r.id, result.owned) } : r)));
      }
      if (failed) setError(`${failed} ${failed === 1 ? "game" : "games"} could not be looked up. They are listed under “Not found”, and running the import again later will retry them.`);
    } catch {
      if (mine === run.current) setError("The connection dropped. Try again.");
    } finally {
      if (mine === run.current) setBusy(null);
    }
  }

  const update = (id: number, patch: Partial<Row>) => setRows((now) => now!.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const groups = useMemo(() => {
    const open = (rows ?? []).filter((r) => !r.owned);
    return {
      unsure: open.filter((r) => !r.match && r.searched && r.choices.length > 0),
      ready: open.filter((r) => r.match && !r.subscription),
      plus: open.filter((r) => r.match && r.subscription),
      missing: open.filter((r) => !r.match && r.searched && r.choices.length === 0),
      waiting: open.filter((r) => !r.searched).length,
      owned: (rows ?? []).filter((r) => r.owned),
    };
  }, [rows]);
  const chosen = (rows ?? []).filter((r) => r.ticked && r.match && !r.owned);

  async function add() {
    const mine = ++run.current;
    setError(null);
    const picks: ImportPick[] = chosen.map((r) => ({ sourceId: r.match!.sourceId, format: r.format, platform: r.platform }));
    const total = { added: 0, already: 0 };
    let unknown = 0;
    try {
      for (let i = 0; i < picks.length; i += ADD) {
        setBusy(`Adding ${Math.min(i + ADD, picks.length)} of ${picks.length}…`);
        const result = await addGames(picks.slice(i, i + ADD));
        if (mine !== run.current) return;
        if ("error" in result) {
          setError(result.error);
          return;
        }
        total.added += result.added;
        total.already += result.already;
        unknown += result.unknown;
      }
      setReport(total);
      setRows(null);
      setList("");
      if (unknown) setError(`${unknown} could not be added because the games database did not return them.`);
      window.scrollTo({ top: 0 });
    } catch {
      setError("The connection dropped. Press Add again: nothing is added twice.");
    } finally {
      if (mine === run.current) setBusy(null);
    }
  }

  const startOver = () => {
    run.current++;
    setRows(null);
    setBusy(null);
    setError(null);
  };

  const problem = error && (
    <p role="alert" className={`${CARD} border border-line-strong px-4 py-3 text-sm`}>
      {error}
    </p>
  );

  if (rows) {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 ref={heading} tabIndex={-1} className="font-display text-[22px] font-bold outline-none">
              {rows.length} {rows.length === 1 ? "game" : "games"} found
            </h2>
            <p className="mt-1 text-muted">Nothing is added until you press Add.</p>
          </div>
          <button type="button" onClick={startOver} className="inline-flex min-h-11 shrink-0 items-center text-muted underline">
            Start over
          </button>
        </div>
        {problem}

        {groups.unsure.length > 0 && (
          <Group title="Which one is it?" count={groups.unsure.length} hint="More than one game fits, or none has exactly this name. Skip any you don't want.">
            {groups.unsure.map((r) => (
              <Unsure key={r.id} row={r} onPick={(match) => update(r.id, { ...pickOf(r, match, copies) })} />
            ))}
          </Group>
        )}
        {groups.ready.length > 0 && (
          <Group title="Ready to add" count={groups.ready.length} all={groups.ready} onAll={(ticked) => setRows((now) => now!.map((r) => (groups.ready.some((g) => g.id === r.id) ? { ...r, ticked } : r)))}>
            {groups.ready.map((r) => (
              <Ready key={r.id} row={r} onTick={(ticked) => update(r.id, { ticked })} onWrong={() => update(r.id, { match: null, ticked: false })} />
            ))}
          </Group>
        )}
        {groups.plus.length > 0 && (
          <Group
            title="From PS Plus"
            count={groups.plus.length}
            hint="Claimed with the subscription, not bought. Left out unless you tick them."
            all={groups.plus}
            onAll={(ticked) => setRows((now) => now!.map((r) => (groups.plus.some((g) => g.id === r.id) ? { ...r, ticked } : r)))}
          >
            {groups.plus.map((r) => (
              <Ready key={r.id} row={r} onTick={(ticked) => update(r.id, { ticked })} onWrong={() => update(r.id, { match: null, ticked: false })} />
            ))}
          </Group>
        )}
        {groups.missing.length > 0 && (
          <Group title="Not found" count={groups.missing.length} hint="Often an app, a demo or an add-on. Search if one is a game you want.">
            {groups.missing.map((r) => (
              <Unsure key={r.id} row={r} onPick={(match) => update(r.id, { ...pickOf(r, match, copies) })} />
            ))}
          </Group>
        )}
        {groups.owned.length > 0 && (
          <details className={`${CARD} px-4`}>
            <summary className="flex min-h-12 cursor-pointer items-center font-medium">Already on your shelf · {groups.owned.length}</summary>
            <ul className="pb-3 text-muted">
              {groups.owned.map((r) => (
                <li key={r.id} className="py-1">
                  {r.match?.name ?? r.name}
                </li>
              ))}
            </ul>
          </details>
        )}

        <div className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-10 -mx-4 border-t border-line bg-ground px-4 py-3 md:bottom-0">
          <p role="status" className="sr-only">
            {busy}
          </p>
          <button type="button" onClick={add} disabled={busy !== null || chosen.length === 0} className={`${BUTTON_PRIMARY} w-full disabled:opacity-60`}>
            {busy ?? (chosen.length ? `Add ${chosen.length} ${chosen.length === 1 ? "game" : "games"}` : "Nothing ticked to add")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {report && (
        <p role="status" className={`${CARD} border border-accent px-4 py-3`}>
          Added {report.added} {report.added === 1 ? "game" : "games"}.{report.already > 0 && ` ${report.already} ${report.already === 1 ? "was" : "were"} already on your shelf.`}{" "}
          <a href="/shelf?show=games" className="underline">
            See your games
          </a>
        </p>
      )}
      <div role="group" aria-label="Where the games are" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
        {SOURCES.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={source === id}
            disabled={busy !== null}
            onClick={() => {
              setSource(id);
              setError(null);
            }}
            className={pill(source === id)}
          >
            {label}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void find();
        }}
        className="flex flex-col gap-4"
      >
        {source === "steam" && (
          <>
            <p className="text-ink-soft">
              Every game your Steam account owns. In Steam, “Game details” must be Public:{" "}
              <a href="https://steamcommunity.com/my/edit/settings" target="_blank" rel="noreferrer" className="underline">
                open your privacy settings
              </a>
              .
            </p>
            <label className="flex flex-col gap-1 text-[13px] text-muted">
              Steam profile address, name or id
              <input value={profile} onChange={(e) => setProfile(e.target.value)} required autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="steamcommunity.com/id/yourname" className={FIELD} />
            </label>
          </>
        )}
        {source === "playstation" && (
          <>
            <p className="text-ink-soft">The PS4 and PS5 games on your account. Sony&apos;s list leaves out PS3 and Vita games.</p>
            <ol className="flex list-decimal flex-col gap-2 pl-5 text-ink-soft">
              <li>
                Sign in at{" "}
                <a href="https://www.playstation.com/" target="_blank" rel="noreferrer" className="underline">
                  playstation.com
                </a>
                .
              </li>
              <li>
                In the same browser, open{" "}
                <a href="https://ca.account.sony.com/api/v1/ssocookie" target="_blank" rel="noreferrer" className="underline">
                  Sony&apos;s code page
                </a>
                .
              </li>
              <li>Copy everything on it and paste it here.</li>
            </ol>
            <label className="flex flex-col gap-1 text-[13px] text-muted">
              The code
              <input type="password" value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="off" placeholder='{"npsso":"…"}' className={FIELD} />
            </label>
            <p className="text-[13px] text-muted">This code works like a password for your account, so don&apos;t share it anywhere else. It is used once to read the list and is not saved.</p>
          </>
        )}
        {source === "xbox" && (
          <>
            <p className="text-ink-soft">
              Microsoft has no way for an app to tell what you bought from what Game Pass gave you, so this reads your order history. Open{" "}
              <a href="https://account.microsoft.com/billing/orders" target="_blank" rel="noreferrer" className="underline">
                your Microsoft orders
              </a>
              , show the years you want, select the whole page, copy it, and paste it here. Prices, dates and subscriptions are dropped.
            </p>
            <ListField label="Orders, or one game on each line" value={list} onChange={setList} placeholder={"Halo Infinite\nForza Horizon 5"} />
          </>
        )}
        {source === "shelf" && (
          <>
            <p className="text-ink-soft">Type or paste your discs and cartridges, one on each line. Add the console in brackets where it differs from the one chosen here.</p>
            <fieldset className="flex min-w-0 flex-col gap-2">
              <legend className="mb-2 text-[13px] text-muted">Console</legend>
              <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
                {CONSOLES.map(([label, value]) => (
                  <button key={label} type="button" aria-pressed={platform === value} onClick={() => setPlatform(value)} className={pill(platform === value)}>
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
            <ListField label="Games" value={list} onChange={setList} placeholder={"Elden Ring\nGod of War (PS4)\nMetroid Dread (Switch)"} />
          </>
        )}
        {problem}
        <button disabled={busy !== null} className={`${BUTTON_PRIMARY} disabled:opacity-60`}>
          {busy ?? "Find my games"}
        </button>
      </form>
    </div>
  );
}

function pickOf(row: Row, match: GameChoice, copies: OwnedCopy[]): Partial<Row> {
  const owned = isOwned({ ...row, match }, copies);
  return { match, owned, ticked: !owned };
}

function ListField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="flex flex-col gap-1 text-[13px] text-muted">
      {label}
      <textarea value={value} onChange={(e) => onChange(e.target.value)} required rows={8} spellCheck={false} placeholder={placeholder} className={`${FIELD} py-3`} />
    </label>
  );
}

function Group({ title, count, hint, all, onAll, children }: { title: string; count: number; hint?: string; all?: Row[]; onAll?: (ticked: boolean) => void; children: React.ReactNode }) {
  const every = all?.every((r) => r.ticked);
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <div className="flex min-h-11 items-center justify-between gap-4">
        <h3 className="font-display text-lg font-bold">
          {title} · {count}
        </h3>
        {onAll && (
          <button type="button" onClick={() => onAll(!every)} className="inline-flex min-h-11 items-center text-muted underline">
            {every ? "Untick all" : "Tick all"}
          </button>
        )}
      </div>
      {hint && <p className="-mt-1 text-[13px] text-muted">{hint}</p>}
      <ul className={`${CARD} divide-y divide-line`}>{children}</ul>
    </section>
  );
}

const detail = (r: Row) => [r.platform || r.format !== "game_disc" ? copyLabel(r) : null, r.note].filter(Boolean).join(" · ");

function Ready({ row, onTick, onWrong }: { row: Row; onTick: (ticked: boolean) => void; onWrong: () => void }) {
  const match = row.match!;
  const renamed = normalizeGameName(match.name) !== normalizeGameName(row.name);
  return (
    <li className="flex items-center gap-2 pr-2">
      <label className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 pl-4">
        <input type="checkbox" checked={row.ticked} onChange={(e) => onTick(e.target.checked)} className="size-5 shrink-0 accent-[var(--color-accent)]" />
        <Poster name={match.name} url={match.posterUrl} sizes="32px" className="w-8" />
        <span className="min-w-0">
          <span className="block font-semibold">
            {match.name}
            {match.year && <span className="font-normal text-muted"> ({match.year})</span>}
          </span>
          <span className="block text-[13px] text-muted">
            {detail(row)}
            {renamed && ` · listed as “${row.name}”`}
          </span>
        </span>
      </label>
      <button type="button" onClick={onWrong} aria-label={`${match.name} is the wrong game`} className="inline-flex min-h-11 shrink-0 items-center px-2 text-[13px] text-muted underline">
        Wrong?
      </button>
    </li>
  );
}

/** A listed game with no sure match: the likely ones to pick from, and a search for the rest. */
function Unsure({ row, onPick }: { row: Row; onPick: (match: GameChoice) => void }) {
  const [query, setQuery] = useState(row.name);
  const [choices, setChoices] = useState<GameChoice[] | null>(null);
  const [state, setState] = useState<"idle" | "searching" | "failed">("idle");
  const shown = choices ?? row.choices;
  const search = async () => {
    setState("searching");
    const [answer] = await matchNames([{ name: query, format: row.format, platform: row.platform }]).catch(() => [null]);
    if (answer) setChoices(answer.choices);
    setState(answer ? "idle" : "failed");
  };
  return (
    <li>
      <details>
        <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 px-4 py-2">
          <span className="min-w-0">
            <span className="block font-semibold">{row.name}</span>
            <span className="block text-[13px] text-muted">{detail(row)}</span>
          </span>
          <span className="shrink-0 text-accent">{shown.length ? "Choose" : "Search"}</span>
        </summary>
        <div className="flex flex-col gap-2 px-4 pb-4">
          {shown.map((c) => (
            <button key={c.sourceId} type="button" onClick={() => onPick(c)} className="flex min-h-14 items-center gap-3 rounded-lg border border-line-strong px-2 py-1.5 text-left">
              <Poster name={c.name} url={c.posterUrl} sizes="32px" className="w-8" />
              <span className="min-w-0">
                <span className="font-semibold">{c.name}</span>
                {c.year && <span className="text-muted"> ({c.year})</span>}
                <span className="block truncate text-[13px] text-muted">{c.platforms.join(", ")}</span>
              </span>
            </button>
          ))}
          {choices?.length === 0 && <p className="text-sm text-muted">Nothing found for that.</p>}
          {state === "failed" && <p role="alert" className="text-sm">The search did not work just now. Try again.</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void search();
            }}
            className="flex gap-2"
          >
            <input aria-label={`Search for ${row.name}`} value={query} onChange={(e) => setQuery(e.target.value)} enterKeyHint="search" className={FIELD} />
            <button disabled={state === "searching"} className={`${BUTTON_QUIET} shrink-0`}>
              {state === "searching" ? "…" : "Search"}
            </button>
          </form>
        </div>
      </details>
    </li>
  );
}
