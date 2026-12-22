"use client";
// A sheet that slides up from the bottom of a phone screen, and sits in the
// middle of a wider one. Built on <dialog>, so focus, Escape and the backdrop
// behave the way the browser already does them.
import { useRef } from "react";

export function Sheet({
  label,
  title,
  buttonClassName,
  buttonLabel,
  children,
}: {
  /** The words on the button that opens the sheet. */
  label: React.ReactNode;
  title: string;
  buttonClassName: string;
  /** What a screen reader calls the button, when its words are not enough. */
  buttonLabel?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" aria-label={buttonLabel} aria-haspopup="dialog" className={buttonClassName} onClick={() => ref.current?.showModal()}>
        {label}
      </button>
      <dialog
        ref={ref}
        aria-label={title}
        // A press on the backdrop lands on the dialog itself; one inside lands on
        // a child. Following a link closes the sheet too, because the layout, and
        // any sheet in it, stays on screen when the page changes.
        onClick={(event) => {
          if (event.target === ref.current || (event.target as Element).closest("a[href]")) ref.current?.close();
        }}
        // Close once a form inside has been sent.
        onSubmit={() => setTimeout(() => ref.current?.close(), 0)}
        className="sheet m-0 mt-auto w-full max-w-none rounded-t-2xl bg-surface p-0 text-ink backdrop:bg-black/60 md:m-auto md:max-w-md md:rounded-2xl"
      >
        <div className="flex flex-col gap-4 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-xl font-bold">{title}</h2>
            <button type="button" onClick={() => ref.current?.close()} className="min-h-11 rounded-lg px-3 text-muted">
              Close
            </button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}
