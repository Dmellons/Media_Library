"use client";
// The household's things standing on their shelves, spine out. Pressing one
// pulls it out: it leaves its place, turns to show its cover, and can be opened
// or put back.
//
// The pulled-out one is a box drawn in 3D. It starts exactly over its spine on
// the shelf, seen from the side, and moves from there; going back, it returns
// to wherever that spine now is.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { themeFor } from "@/lib/palette";
import { posterSrcSet } from "@/lib/artwork";
import type { Spine } from "@/lib/spine";
import { Poster } from "./poster";
import { BUTTON_PRIMARY, BUTTON_QUIET } from "./ui";

export type ShelfItem = {
  key: string;
  name: string;
  /** "Movie · 2024 · 2h 46m". */
  meta: string;
  posterUrl: string | null;
  fullUrl?: string;
  square: boolean;
  color: string;
  spine: Spine;
  facts: [label: string, value: string][];
  href: string;
  /** What following the link does: "Open", or "Find it" for a copy with no title yet. */
  action: string;
};
export type ShelfBay = { id: string; name: string; count: number; /** The page with this whole shelf, when this is only its start. */ href?: string; items: ShelfItem[] };

/** How much larger things stand on a wide screen: heights, and widths a little less so more of them fit. */
const WIDE = "(min-width: 1024px)";
const SCALE = "[--u:1] [--w:1] lg:[--u:1.36] lg:[--w:1.28]";

type Place = { x: number; y: number; w: number; h: number };
/** in: over its spine. tug: a finger's width out. out: held up. back and home: the same, returning. */
type Phase = "in" | "tug" | "out" | "back" | "home";
type Pulled = { item: ShelfItem; phase: Phase; from: Place | null };

const MOVES: Record<Phase, string> = {
  in: "none",
  tug: "transform 200ms ease-out",
  out: "transform 750ms cubic-bezier(.2,.75,.2,1)",
  back: "transform 520ms cubic-bezier(.5,0,.3,1)",
  home: "transform 180ms ease-in",
};

const prefersCalm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const spineFor = (key: string) => document.querySelector<HTMLElement>(`[data-spine="${CSS.escape(key)}"]`);

function placeOf(key: string): Place | null {
  const spine = spineFor(key);
  if (!spine) return null;
  const r = spine.getBoundingClientRect();
  // Hovering lifts a spine; its place is where it stands.
  const lift = new DOMMatrixReadOnly(getComputedStyle(spine).transform).m42;
  return { x: r.left, y: r.top - lift, w: r.width, h: r.height };
}

export function Bookcase({ bays, whole, pull: first }: { bays: ShelfBay[]; /** One shelf in full, on as many planks as it needs. */ whole: boolean; /** The one to pull out on arrival. */ pull?: string }) {
  const [pulled, setPulled] = useState<Pulled | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const pull = useCallback((item: ShelfItem) => {
    clearTimeout(timer.current);
    const from = placeOf(item.key);
    if (!from || prefersCalm()) return setPulled({ item, phase: "out", from: null });
    const go = (phase: Phase) => setPulled({ item, phase, from });
    go("in");
    timer.current = setTimeout(() => {
      go("tug");
      timer.current = setTimeout(() => go("out"), 210);
    }, 40);
  }, []);

  const putBack = () => {
    if (!pulled || pulled.phase === "back" || pulled.phase === "home") return;
    clearTimeout(timer.current);
    const { item } = pulled;
    const done = () => setPulled(null);
    const from = placeOf(item.key);
    if (!from || prefersCalm()) return done();
    setPulled({ item, phase: "back", from });
    timer.current = setTimeout(() => {
      setPulled({ item, phase: "home", from });
      timer.current = setTimeout(done, 190);
    }, 530);
  };

  useEffect(() => {
    const item = first && bays.flatMap((b) => b.items).find((i) => i.key === first);
    if (item) {
      spineFor(item.key)?.scrollIntoView({ block: "center", inline: "center" });
      timer.current = setTimeout(() => {
        // Coming back to this page, or loading it again, should not pull it out once more.
        const url = new URL(window.location.href);
        url.searchParams.delete("pull");
        window.history.replaceState(null, "", url);
        pull(item);
      }, 450);
    }
    return () => clearTimeout(timer.current);
    // Only on arrival: the shelf itself does not change what is being held.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div className={`-mx-4 grid grid-cols-1 md:mx-0 md:border-x-[14px] md:border-t-[14px] md:border-wood md:bg-wood ${SCALE} ${whole ? "" : "lg:grid-cols-2 lg:gap-x-3.5"}`}>
        {bays.map((bay) => (
          <section key={bay.id} aria-label={bay.name} className={`relative min-w-0 ${whole ? "" : "lg:last:odd:col-span-2"}`}>
            <ul
              className={`shelf flex px-4 md:px-5 ${whole ? "flex-wrap" : "overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none]"}`}
            >
              {bay.items.map((item) => (
                <li key={item.key} className="mr-0.5 mb-(--plank) flex h-(--row) shrink-0 items-end lg:mr-[3px]">
                  <button
                    type="button"
                    data-spine={item.key}
                    aria-label={`Pull out ${item.name}`}
                    aria-haspopup="dialog"
                    onClick={() => pull(item)}
                    className={`spine transition-transform duration-200 ${pulled?.item.key === item.key && pulled.from ? "opacity-0" : ""}`}
                    style={{ width: `calc(var(--w) * ${item.spine.width}px)`, height: `calc(var(--u) * ${item.spine.height}px)` }}
                  >
                    <SpineFace item={item} />
                  </button>
                </li>
              ))}
            </ul>
            <div className={`pointer-events-none absolute inset-x-0 bottom-0 flex h-8 items-center justify-between px-4 pt-1.5 text-sm font-bold text-[#fbeede] md:px-5 ${whole ? "hidden" : ""}`}>
              <h2>{bay.name}</h2>
              {bay.href && (
                // Taller than the plank it is on, so that a thumb finds it.
                <Link href={bay.href} className="pointer-events-auto relative after:absolute after:-inset-x-4 after:-inset-y-3 hover:underline">
                  See all {bay.count}
                  <span className="sr-only"> {bay.name.toLowerCase()}</span>
                </Link>
              )}
            </div>
          </section>
        ))}
      </div>
      {pulled && <PulledOut pulled={pulled} onPutBack={putBack} />}
    </>
  );
}

/**
 * The side of the case: the middle of its cover, as if the artwork wrapped
 * round, darkened enough for a white title to read on any of it. With no
 * artwork it is the plain colour of its kind.
 */
function SpineFace({ item: { spine, posterUrl: art }, scale }: { item: ShelfItem; /** For the pulled-out box, whose size is not the shelf's. */ scale?: number }) {
  // A long title takes two lines when the case is wide enough for them, and loses the rest.
  const long = spine.label.length > 14 || spine.width < 26;
  const size = long ? 12 : 14;
  const wraps = spine.label.length > 20 && spine.width >= 30;
  return (
    <span className="spine relative block h-full w-full overflow-hidden rounded-t-[2px]" style={{ backgroundColor: spine.color, color: art ? "#fff" : spine.ink }}>
      {art && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- straight from the artwork host: see lib/artwork.ts */}
          <img src={art} srcSet={posterSrcSet(art)} sizes="(min-width: 1024px) 135px, 100px" alt="" loading={scale ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
          <span className="absolute inset-0 bg-[linear-gradient(rgb(0_0_0/0.15),rgb(0_0_0/0.55)_24%,rgb(0_0_0/0.55)_80%,rgb(0_0_0/0.3))]" />
        </>
      )}
      {/* The light down one edge and the shadow down the other, over the artwork. */}
      {art && <span className="spine absolute inset-0" />}
      {spine.band && <span className="absolute inset-x-0 top-0 h-[8%]" style={{ backgroundColor: spine.band }} />}
      <span className={`absolute inset-x-0 bottom-[4%] flex items-center justify-center ${spine.band ? "top-[11%]" : "top-[4%]"}`}>
        <span
          className={`max-h-full overflow-hidden font-bold [writing-mode:vertical-rl] ${wraps ? "max-w-[2.2em] text-center leading-[1.1]" : "leading-[1.15] text-ellipsis whitespace-nowrap"} ${art ? "[text-shadow:0_0_3px_#000,0_0_6px_rgb(0_0_0/0.7)]" : ""}`}
          style={{ fontSize: scale ? size * scale : `calc(var(--w) * ${size}px)` }}
        >
          {spine.label}
        </span>
      </span>
    </span>
  );
}

function PulledOut({ pulled: { item, phase, from }, onPutBack }: { pulled: Pulled; onPutBack: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [screen, setScreen] = useState(() => ({ w: window.innerWidth, h: window.innerHeight, wide: window.matchMedia(WIDE).matches }));
  const held = phase === "out";

  useEffect(() => {
    dialog.current?.showModal();
    const resized = () => setScreen({ w: window.innerWidth, h: window.innerHeight, wide: window.matchMedia(WIDE).matches });
    window.addEventListener("resize", resized);
    return () => {
      window.removeEventListener("resize", resized);
      // By now the dialog has gone, and the spine can take the focus back.
      spineFor(item.key)?.focus({ preventScroll: true });
    };
  }, [item.key]);

  // The box, held up: how large, and where its middle is.
  const beside = screen.w >= 768;
  const tall = Math.min(beside ? 470 : 300, screen.h * (beside ? 0.62 : 0.36));
  const h = item.square ? tall * 0.86 : tall;
  const w = item.square ? h : (h * 2) / 3;
  const x = beside ? screen.w * 0.28 : screen.w / 2;
  const y = beside ? screen.h / 2 : 36 + tall / 2;
  const stood = screen.wide ? { w: item.spine.width * 1.28, h: item.spine.height * 1.36, text: 1.28 / 1.36 } : { w: item.spine.width, h: item.spine.height, text: 1 };
  const depth = (h * stood.w) / stood.h;

  let transform = `translate3d(0px, 0px, 0px) scale3d(1, 1, 1) rotateY(27deg) scale3d(1, 1, ${item.square ? 0.8 : 0.5})`;
  if (!held && from) {
    const k = from.h / h;
    const out = phase === "tug" || phase === "back";
    // Side on, its spine is half a cover nearer than its middle, so the middle goes that far back.
    transform = `translate3d(${from.x + from.w / 2 - x}px, ${from.y + from.h / 2 - y - (out ? 16 : 0)}px, ${(-k * w) / 2 + (out ? 70 : 0)}px) scale3d(${k}, ${k}, ${k}) rotateY(90deg) scale3d(1, 1, 1)`;
  }

  return (
    <dialog
      ref={dialog}
      aria-label={item.name}
      onCancel={(event) => {
        event.preventDefault();
        onPutBack();
      }}
      className="m-0 h-dvh max-h-none w-full max-w-none overflow-x-clip overflow-y-auto bg-transparent p-0 text-ink backdrop:bg-transparent"
      style={themeFor(item.color) as React.CSSProperties}
    >
      {/* A press anywhere around it puts it back, as Escape does; the button says so. */}
      <div aria-hidden="true" onClick={onPutBack} className={`fixed inset-0 bg-ground transition-opacity duration-500 ${held ? "opacity-[0.97]" : "opacity-0"}`} />
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 [perspective:1300px]">
        <div className="absolute [transform-style:preserve-3d]" style={{ left: x - w / 2, top: y - h / 2, width: w, height: h, transform, transition: from ? MOVES[phase] : "none" }}>
          <div className="absolute inset-0 overflow-hidden rounded-r-[5px] rounded-l-[2px] [backface-visibility:hidden]" style={{ transform: `translateZ(${depth / 2}px)` }}>
            <Poster name={item.name} url={item.posterUrl} fullUrl={item.fullUrl} square={item.square} sizes="(min-width: 768px) 313px, 200px" className="h-full w-full rounded-none!" showName priority />
          </div>
          <div className="absolute top-0 [backface-visibility:hidden]" style={{ left: (w - depth) / 2, width: depth, height: h, transform: `rotateY(-90deg) translateZ(${w / 2}px)` }}>
            <SpineFace item={item} scale={(h / item.spine.height) * stood.text} />
          </div>
        </div>
      </div>
      <div
        className={`relative flex min-h-full flex-col justify-end px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] transition-[opacity,translate] duration-300 pointer-events-none md:ml-[52%] md:justify-center md:py-8 md:pr-11 md:pl-0 ${held ? "" : "translate-y-6 opacity-0"}`}
        style={{ paddingTop: beside ? undefined : y + tall / 2 + 28 }}
      >
        <div className="pointer-events-auto">
          <h2 className="text-4xl leading-[1.02] font-black tracking-[-0.035em] break-words md:text-6xl">{item.name}</h2>
          <p className="mt-1.5 text-[17px] text-muted">{item.meta}</p>
          <Facts facts={item.facts} />
          <div className="mt-4 flex gap-2.5">
            <Link href={item.href} className={`${BUTTON_PRIMARY} min-h-12 flex-1 text-[17px] md:flex-none md:px-8`}>
              {item.action}
            </Link>
            <button type="button" onClick={onPutBack} className={`${BUTTON_QUIET} min-h-12 flex-1 text-[17px] md:flex-none`}>
              Put it back
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}

function Facts({ facts }: { facts: [string, string][] }) {
  return (
    <dl className="mt-3 divide-y divide-line-strong/60 border-y border-line-strong/60">
      {facts.map(([label, value]) => (
        <div key={label} className="flex gap-3 py-2">
          <dt className="w-26 shrink-0 text-muted">{label}</dt>
          <dd className="min-w-0 font-bold break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
