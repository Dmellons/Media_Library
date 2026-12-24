"use server";
// app/alert-actions.ts — turning alerts on and off for the browser somebody is using.
import { requireUser } from "@/lib/auth";
import { isPushAddress } from "@/lib/alert-text";
import { addSubscription, alertsConfigured, removeSubscription, sendTo } from "@/lib/alerts";

/** Saves this browser's address for alerts. False when it is not one the app can send to. */
export async function turnOnAlerts(sub: { endpoint: string; p256dh: string; auth: string }): Promise<boolean> {
    const user = await requireUser();
    const { endpoint, p256dh, auth } = Object(sub) as Record<string, unknown>;
    const isKey = (key: unknown): key is string => typeof key === "string" && /^[\w-]{16,200}={0,2}$/.test(key);
    if (!alertsConfigured() || typeof endpoint !== "string" || !isPushAddress(endpoint) || !isKey(p256dh) || !isKey(auth)) return false;
    await addSubscription(user, { endpoint, p256dh, auth });
    return true;
}

export async function turnOffAlerts(endpoint: string): Promise<void> {
    const user = await requireUser();
    if (typeof endpoint === "string") await removeSubscription(user, endpoint);
}

/** Sends one to all of the person's own devices, to see that they arrive. */
export async function tryAlerts(): Promise<boolean> {
    const user = await requireUser();
    return (await sendTo(user.id, { title: "Media Library", body: "Alerts work on this device.", url: "/" })) > 0;
}
