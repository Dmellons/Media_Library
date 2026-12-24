"use client";
// Tonight's pick, large, and everything else that is ready to start, sorted by
// how long it takes. Pressing a title in the lists makes it the pick, and the
// page takes the colour of its poster.
import Link from "next/link";
import { useRef, useState } from "react";
import { setStatus } from "@/app/actions";
import type { Slot } from "@/lib/tonight";
import { Poster } from "./poster";
import { Submit } from "./submit";
import { Tint } from "./tint";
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
  color: string;
  where: string | null;
  length: string | null;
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

  const choose = (id: string) => {
    setChosen(id);
    top.current?.scrollIntoView({ block: "nearest" });
  };

  return (
    <Tint color={pick.color}>
      <div role="group" aria-label="How long have you got" className="-mx-4 flex gap-5 overflow-x-auto px-4 [scrollbar-width:none] md:hidden">
        {groups.map((g) => (
          <button key={g.slot} type="button" aria-pressed={g === group} onClick={() => setChosen(g.picks[0].id)} className={tab(g === group)}>
            {g.name}
          </button>
        ))}
      </div>

      <section ref={top} aria-label="Tonight's pick" className="scroll-mt-20 md:grid md:grid-cols-[300px_minmax(0,1fr)] md:items-end md:gap-11">
        <div className="relative -mx-4 flex h-[330px] items-center justify-center overflow-x-clip md:mx-0 md:block md:h-auto">
          {group.picks.length > 2 && <Beside pick={beside(-1)} side="left" onChoose={choose} />}
          {group.picks.length > 1 && <Beside pick={next} side="right" onChoose={choose} />}
          <Link href={`/title/${pick.id}`} aria-label={`Open ${pick.name}`} className="relative block shadow-[0_18px_40px_rgb(0_0_0/0.5)]">
            <Poster key={pick.id} name={pick.name} url={pick.posterUrl} fullUrl={pick.fullUrl} square={pick.square} sizes={LARGE} className={`rounded-md! md:w-[300px] ${pick.square ? "w-[280px]" : "w-[220px]"}`} showName priority />
          </Link>
        </div>
        <div className="mt-5 min-w-0 md:mt-0">
          <h2 aria-live="polite" className="text-[38px] leading-[1.02] font-black tracking-[-0.035em] break-words md:text-[clamp(3.25rem,7vw,6.5rem)] md:leading-[0.94] md:tracking-[-0.05em]">
            <Link href={`/title/${pick.id}`}>{pick.name}</Link>
          </h2>
          <p className="mt-2 text-[17px] text-muted md:mt-4 md:text-xl">{[pick.where, pick.length ?? pick.kind].filter(Boolean).join(" · ")}</p>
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
                        <span className="mt-0.5 block text-[15px] text-muted">{[p.where, p.length].filter(Boolean).join(" · ")}</span>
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
    </Tint>
  );
}

/** The pick before or after, looking in from the edge of a phone screen. */
function Beside({ pick, side, onChoose }: { pick: Pick; side: "left" | "right"; onChoose: (id: string) => void }) {
  return (
    <button
      type="button"
      aria-label={`Show ${pick.name}`}
      onClick={() => onChoose(pick.id)}
      className={`absolute top-1/2 -translate-y-1/2 opacity-50 md:hidden ${side === "left" ? "right-[calc(50%+130px)]" : "left-[calc(50%+130px)]"}`}
    >
      <Poster name={pick.name} url={pick.posterUrl} square={pick.square} sizes="190px" className="w-[190px] rounded-md!" />
    </button>
  );
}
