// lib/alert-text.ts — the words of an alert, and which browsers may be sent one.

/** One thing worth telling somebody. The key says what it is, so it is said once. */
export type Alert = { key: string; text: string; url: string };
export type Message = { title: string; body: string; url: string };

const SHOWN = 4;

/** Everything new for one person in one message, so a busy day buzzes once. */
export function messageFor(alerts: Alert[]): Message | null {
    if (alerts.length === 0) return null;
    if (alerts.length === 1) return { title: "Media Library", body: alerts[0].text, url: alerts[0].url };
    const lines = alerts.slice(0, SHOWN).map((a) => a.text);
    if (alerts.length > SHOWN) lines.push(`And ${alerts.length - SHOWN} more.`);
    return { title: `${alerts.length} things for you`, body: lines.join("\n"), url: "/" };
}

/** The hours alerts go out in, by the server's clock. The daily refresh is far too early to wake anybody for. */
export const isWakingHour = (now: Date) => now.getHours() >= 9 && now.getHours() < 21;

const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];

/**
 * Whether an address belongs to a browser maker's message service. The browser
 * sends it to us and the server then calls it, so any other address is refused:
 * it could point at something on the home network.
 */
export function isPushAddress(raw: string): boolean {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return false;
    }
    return url.protocol === "https:" && !url.port && !url.username && raw.length <= 1000 && PUSH_HOSTS.some((host) => host.test(url.hostname));
}
