"use client";
// A link to send to somebody: the phone's own share sheet where there is one,
// and otherwise a copy button. The address can always be selected by hand.
import { useState, useSyncExternalStore } from "react";
import { BUTTON_PRIMARY, FIELD } from "./ui";

const never = () => () => {};

export function ShareLink({ url, label, message }: { url: string; label: string; message: string }) {
  const [copied, setCopied] = useState(false);
  // Known only in the browser, so the server's page says "Copy link".
  const canShare = useSyncExternalStore(never, () => typeof navigator.share === "function", () => false);

  const send = async () => {
    try {
      if (canShare) await navigator.share({ text: message, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }
    } catch {
      // They closed the share sheet, or the browser refused: the address is still there to copy.
    }
  };

  return (
    <div className="flex gap-2">
      <input readOnly aria-label={label} value={url} onFocus={(event) => event.target.select()} className={`${FIELD} min-w-0 flex-1 text-ellipsis`} />
      <button type="button" onClick={send} className={`${BUTTON_PRIMARY} shrink-0`}>
        <span aria-live="polite">{copied ? "Copied" : canShare ? "Send" : "Copy link"}</span>
      </button>
    </div>
  );
}
