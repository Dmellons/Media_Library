"use client";
// The switch for alerts on this device. A browser only asks its owner for
// permission after a press, and an iPhone only offers alerts to an app that has
// been added to the Home Screen.
import { useEffect, useState } from "react";
import { tryAlerts, turnOffAlerts, turnOnAlerts } from "@/app/alert-actions";
import { BUTTON_PRIMARY, BUTTON_QUIET } from "./ui";

type State = "looking" | "on" | "off" | "blocked" | "install" | "unable";

const worker = () => navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).then(() => navigator.serviceWorker.ready);
const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function look(): Promise<State> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return /iPhone|iPad/.test(navigator.userAgent) ? "install" : "unable";
  }
  if (Notification.permission === "denied") return "blocked";
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ? "on" : "off";
}

export function AlertSwitch({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<State>("looking");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    look().then(setState, () => setState("unable"));
  }, []);

  const run = (work: () => Promise<void>) => async () => {
    setBusy(true);
    setNote(null);
    try {
      await work();
    } catch (error) {
      console.error(error);
      setNote("That did not work. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  };
  const turnOn = run(async () => {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return setState(permission === "denied" ? "blocked" : "off");
    const subscription = await (await worker()).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) });
    const { endpoint, keys } = subscription.toJSON();
    if (await turnOnAlerts({ endpoint: endpoint!, p256dh: keys!.p256dh, auth: keys!.auth })) return setState("on");
    await subscription.unsubscribe();
    setNote("This browser's alerts are not supported.");
  });
  const turnOff = run(async () => {
    const subscription = await (await worker()).pushManager.getSubscription();
    if (subscription) {
      await turnOffAlerts(subscription.endpoint);
      await subscription.unsubscribe();
    }
    setState("off");
  });
  const test = run(async () => setNote((await tryAlerts()) ? "Sent. It can take a few seconds to arrive." : "It could not be sent. Turn alerts off and on again."));

  return (
    <div className="flex flex-col items-start gap-3">
      {state === "off" && (
        <button type="button" onClick={turnOn} disabled={busy} className={`${BUTTON_PRIMARY} disabled:opacity-60`}>
          Turn on alerts on this device
        </button>
      )}
      {state === "on" && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={test} disabled={busy} className={`${BUTTON_QUIET} disabled:opacity-60`}>
            Send me one now
          </button>
          <button type="button" onClick={turnOff} disabled={busy} className={`${BUTTON_QUIET} disabled:opacity-60`}>
            Turn off
          </button>
        </div>
      )}
      <p role="status" className="text-ink-soft empty:hidden">
        {note ??
          {
            looking: "",
            on: "On for this device.",
            off: "",
            blocked: "Alerts from this site are blocked. Allow them in your browser's or phone's settings, then come back.",
            install: "On an iPhone or iPad, first add the app to the Home Screen: open it in Safari, press Share, then Add to Home Screen. Alerts can be turned on from there.",
            unable: "This browser can't show alerts.",
          }[state]}
      </p>
    </div>
  );
}
