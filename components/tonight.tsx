"use client";
// Tonight's pick, large, standing on a ledge under a picture lamp, and everything else that is ready to start, sorted by
// how long it takes. Pressing a title in the lists makes it the pick.
import Link from "next/link";
import { useRef, useState } from "react";
import { setStatus } from "@/app/actions";
import type { Slot } from "@/lib/tonight";
import { Poster } from "./poster";
import { Submit } from "./submit";
import { BUTTON_PRIMARY, BUTTON_QUIET, tab } from "./ui";

export type Pick = {
  id: string;
  name: string;
  /** "Movie", "Show". */
  kind: string;
  posterUrl: string | null;
  /** A board game's box at full size. */
  fullUrl?: string;
  square: boolean;
  /** Its poster's colour, for the light behind it. */
  color: string;
  where: string | null;
  length: string | null;
  /** Whose queue it is from, when it is not in everybody's. */
  queuedBy?: string;
};
export type PickGroup = { slot: Slot; name: string; picks: Pick[] };

/** How many titles a list shows before it is asked for the rest. */
const SHOWN = 5;
const LARGE = "(min-width: 768px) 300px, 220px";

export function TonightPicks({ groups, first, children }: { groups: PickGroup[]; first: string; children: React.ReactNode }) {
  const [chosen, setChosen] = useState(first);
  const [open, setOpen] = useState<Slot[]>([]);
  const top = useRef<HTMLDivElement>(null);
  // A pick that has been started leaves the lists, so the next page may not have it.
  const group = groups.find((g) => g.picks.some((p) => p.id === chosen)) ?? groups[0];
  const at = Math.max(0, group.picks.findIndex((p) => p.id === chosen));
  const pick = group.picks[at];
  const beside = (step: number) => group.picks[(at + step + group.picks.length) % group.picks.length];
  // The only one of its length gives way to the next length.
  const next = group.picks.length > 1 ? beside(1) : groups[(groups.indexOf(group) + 1) % groups.length].picks[0];
  // What stands beside it: the next one first, then the rest of its length, then the others.
  const others = [next, ...group.picks, ...groups.flatMap((g) => g.picks)].filter((p, i, all) => p !== pick && all.indexOf(p) === i);
  const before = group.picks.length > 2 ? beside(-1) : others[1];

  const choose = (id: string) => {
    setChosen(id);
    top.current?.scrollIntoView({ block: "nearest" });
  };

  return (
    <>
      <div role="group" aria-label="How long have you got" className="-mx-4 flex gap-5 overflow-x-auto px-4 [scrollbar-width:none] md:hidden">
        {groups.map((g) => (
          <button key={g.slot} type="button" aria-pressed={g === group} onClick={() => setChosen(g.picks[0].id)} className={tab(g === group)}>
            {g.name}
          </button>
        ))}
      </div>

      <section ref={top} aria-label="Tonight's pick" className="relative scroll-mt-20 md:grid md:grid-cols-[300px_minmax(0,1fr)] md:items-end md:gap-11 lg:grid-cols-[300px_minmax(0,1fr)_auto]">
        <div className="relative -mx-4 flex h-[374px] items-end justify-center overflow-x-clip pb-3.5 md:static md:mx-0 md:block md:h-auto md:pt-11">
          <Lamp color={pick.color} />
          {before && <Beside pick={before} side="left" onChoose={choose} />}
          {others[0] && <Beside pick={others[0]} side="right" onChoose={choose} />}
          <Link href={`/title/${pick.id}`} aria-label={`Open ${pick.name}`} className="relative block shadow-[0_6px_30px_rgb(0_0_0/0.55)]">
            <Poster key={pick.id} name={pick.name} url={pick.posterUrl} fullUrl={pick.fullUrl} square={pick.square} sizes={LARGE} className={`rounded-b-none! md:w-[300px] ${pick.square ? "w-[280px]" : "w-[220px]"}`} showName priority />
          </Link>
          {/* The ledge runs under everything in the row on a wide screen, and edge to edge on a phone. */}
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-3.5 bg-linear-to-b from-wood-light from-25% to-wood to-25% shadow-[0_14px_22px_-6px_rgb(0_0_0/0.6)]" />
        </div>
        <div className="relative mt-5 min-w-0 md:mt-0 md:pt-11 md:pb-12">
          <h2 aria-live="polite" className="text-[38px] leading-[1.02] font-black tracking-[-0.035em] break-words md:text-[clamp(3.25rem,7vw,6.5rem)] md:leading-[0.94] md:tracking-[-0.05em]">
            <Link href={`/title/${pick.id}`}>{pick.name}</Link>
          </h2>
          <p className="mt-2 text-[17px] text-muted md:mt-4 md:text-xl">{[pick.where, pick.length ?? pick.kind, pick.queuedBy].filter(Boolean).join(" · ")}</p>
          <div className="mt-4 flex gap-2.5 md:mt-6">
            {/* Moving on first keeps the place in the list once this one has left it. */}
            <form action={setStatus} onSubmit={() => setTimeout(() => setChosen(next.id), 0)} className="flex-1 md:flex-none">
              <input type="hidden" name="titleId" value={pick.id} />
              <input type="hidden" name="status" value="in_progress" />
              <Submit className={`${BUTTON_PRIMARY} min-h-12 w-full text-[17px]`}>Start it</Submit>
            </form>
            {next !== pick && (
              <button type="button" onClick={() => setChosen(next.id)} className={`${BUTTON_QUIET} min-h-12 flex-1 text-[17px] md:flex-none`}>
                Not tonight
              </button>
            )}
          </div>
        </div>
        <ul aria-label="Also ready" className="relative hidden items-end gap-3 pr-3 pb-3.5 lg:flex">
          {others.slice(0, 2).map((p) => (
            <li key={p.id}>
              <button type="button" aria-label={`Show ${p.name}`} onClick={() => choose(p.id)} className="block brightness-75 transition-[filter] hover:brightness-100">
                <Poster name={p.name} url={p.posterUrl} square={p.square} sizes="132px" className="w-[132px] rounded-b-none!" showName />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid grid-cols-1 items-start gap-x-7 gap-y-9 md:grid-cols-2 lg:grid-cols-3">
        {groups.map((g) => {
          const all = open.includes(g.slot);
          return (
            <section key={g.slot} className={`border-t-[3px] border-ink pt-2 ${g === group ? "" : "hidden md:block"}`}>
              <h2 className="text-lg font-extrabold text-accent">{g.name}</h2>
              <ul className="divide-y divide-line">
                {(all ? g.picks : g.picks.slice(0, SHOWN)).map((p) => (
                  <li key={p.id}>
                    <button type="button" aria-pressed={p.id === pick.id} onClick={() => choose(p.id)} className="flex w-full items-center gap-3.5 py-2.5 text-left">
                      <span className="min-w-0 flex-1">
                        <span className={`line-clamp-2 text-xl leading-tight font-extrabold tracking-tight ${p.id === pick.id ? "text-accent" : ""}`}>{p.name}</span>
                        <span className="mt-0.5 block text-[15px] text-muted">{[p.where, p.length, p.queuedBy].filter(Boolean).join(" · ")}</span>
                      </span>
                      <Poster name={p.name} url={p.posterUrl} square={p.square} sizes="44px" className="w-11" />
                    </button>
                  </li>
                ))}
              </ul>
              {g.picks.length > SHOWN && !all && (
                <button type="button" onClick={() => setOpen([...open, g.slot])} className="min-h-11 text-[15px] font-bold underline underline-offset-4">
                  Show all {g.picks.length}
                </button>
              )}
            </section>
          );
        })}
      </div>
      {children}
    </>
  );
}

/** A brass picture lamp over the pick, its light down the wall, and the poster's own colour spilling round it. */
function Lamp({ color }: { color: string }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 w-[220px] -translate-x-1/2 md:left-0 md:w-[300px] md:translate-x-0">
      <div className="absolute -inset-x-16 top-14 bottom-0 rounded-full opacity-45 blur-3xl transition-colors duration-700" style={{ backgroundColor: color }} />
      {/* The blur is on the outside, or the clip would cut its soft edge off. */}
      <div className="absolute -inset-x-28 top-4 bottom-0 blur-lg">
        <div className="h-full bg-[linear-gradient(#ffc27a80,#ffc27a33_45%,transparent_95%)] [clip-path:polygon(38%_0,62%_0,100%_100%,0_100%)]" />
      </div>
      <div className="absolute top-0 left-1/2 h-3 w-0.5 -translate-x-1/2 bg-[#8a6a35]" />
      <div className="absolute top-2 left-1/2 h-2.5 w-28 -translate-x-1/2 rounded-t-full bg-linear-to-b from-[#e2bd75] to-[#8a6a35] shadow-[0_3px_10px_2px_#ffc27a99] md:w-36" />
    </div>
  );
}

/** Another pick standing further along the ledge, looking in from the edge of a phone screen. */
function Beside({ pick, side, onChoose }: { pick: Pick; side: "left" | "right"; onChoose: (id: string) => void }) {
  return (
    <button
      type="button"
      aria-label={`Show ${pick.name}`}
      onClick={() => onChoose(pick.id)}
      className={`absolute bottom-3.5 brightness-50 md:hidden ${side === "left" ? "right-[calc(50%+126px)]" : "left-[calc(50%+126px)]"}`}
    >
      <Poster name={pick.name} url={pick.posterUrl} square={pick.square} sizes="180px" className="w-[180px] rounded-b-none!" />
    </button>
  );
}
