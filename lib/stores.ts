// lib/stores.ts — the games an account owns, read from the store itself.
//
// Steam has a documented API. PlayStation does not: this makes the requests
// Sony's own library page makes, so Sony can change it without notice. The
// person gives a sign-in code (an "NPSSO") each time; it is used for this one
// read and is never stored or logged. Xbox has no such read that tells
// purchases from Game Pass, so its games come from a pasted list.
import "server-only";

const TIMEOUT_MS = 15_000;
// STEAM_BASE_URL and PSN_BASE_URL exist so tests can point at a local stand-in.
const STEAM = process.env.STEAM_BASE_URL || "https://api.steampowered.com";
const PSN_AUTH = `${process.env.PSN_BASE_URL || "https://ca.account.sony.com"}/api/authz/v3/oauth`;
const PSN_LIBRARY = `${process.env.PSN_BASE_URL || "https://web.np.playstation.com"}/api/graphql/v1/op`;

/** Something the person can put right; its message is shown to them. */
export class StoreError extends Error {}

export type OwnedGame = { name: string; storeId: string | null; note: string | null; /** Comes with a subscription, so it goes when that does. */ subscription: boolean };

// ---------------------------------------------------------------------------
// Steam
// ---------------------------------------------------------------------------

async function steam<T>(path: string, params: Record<string, string>): Promise<T> {
    const key = process.env.STEAM_API_KEY;
    if (!key) throw new StoreError("Steam is not set up on the server yet: STEAM_API_KEY is missing from .env.");
    const res = await fetch(`${STEAM}/${path}?${new URLSearchParams({ key, format: "json", ...params })}`, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status === 401 || res.status === 403) throw new StoreError("Steam refused the server's key. Check STEAM_API_KEY in .env.");
    // The address holds the key, so it stays out of the message.
    if (!res.ok) throw new Error(`Steam ${res.status} for ${path}`);
    return res.json() as Promise<T>;
}

/** The 17-digit id from an id, a profile address, or the name in one. */
export async function resolveSteamId(input: string): Promise<string> {
    const given = input.trim();
    const part = given.match(/steamcommunity\.com\/(?:profiles|id)\/([^/?#\s]+)/i)?.[1] ?? given;
    if (/^\d{17}$/.test(part)) return part;
    if (/^[\w-]{2,64}$/.test(part)) {
        const { response } = await steam<{ response?: { success?: number; steamid?: string } }>("ISteamUser/ResolveVanityURL/v1/", { vanityurl: part });
        if (response?.success === 1 && response.steamid) return response.steamid;
    }
    throw new StoreError("Steam has no profile by that name. Paste the address of your profile page.");
}

export async function steamGames(steamId: string): Promise<OwnedGame[]> {
    const { response } = await steam<{ response?: { games?: { appid: number; name?: string; playtime_forever?: number }[] } }>("IPlayerService/GetOwnedGames/v1/", {
        steamid: steamId,
        include_appinfo: "1",
        // Without this Steam leaves out games it has not reviewed yet.
        skip_unvetted_apps: "0",
    });
    // A private profile gets an empty answer, not an error.
    if (!response?.games?.length) throw new StoreError("Steam showed no games. In Steam, open Edit Profile, Privacy Settings, set “Game details” to Public, then try again. You can set it back afterwards.");
    return response.games
        .filter((g) => g.name)
        .map((g) => {
            const hours = Math.round((g.playtime_forever ?? 0) / 60);
            return { name: g.name!, storeId: String(g.appid), note: hours ? `${hours} h played` : null, subscription: false };
        });
}

// ---------------------------------------------------------------------------
// PlayStation
// ---------------------------------------------------------------------------

// The PlayStation phone app's own public client, the one every open-source
// PlayStation library uses (github.com/achievements-app/psn-api). Not a secret of ours.
const PSN_CLIENT = "09515159-7237-4370-9b40-3806e67c0891";
const PSN_BASIC = "MDk1MTUxNTktNzIzNy00MzcwLTliNDAtMzgwNmU2N2MwODkxOnVjUGprYTV0bnRCMktxc1A=";
const PSN_REDIRECT = "com.scee.psxandroid.scecompcall://redirect";
/** Names the query Sony's library page runs. If Sony changes the query, psn-api's operationHashes.ts will have the new one. */
const PSN_PURCHASED_HASH = "827a423f6a8ddca4107ac01395af2ec0eafd8396fc7fa204aaf9b7ed2eefa168";
const PSN_PAGE = 100;

/** The code itself, whether pasted alone or as the whole {"npsso":"…"} page. */
export const readNpsso = (input: string): string | null => input.match(/"npsso"\s*:\s*"([A-Za-z0-9]+)"/)?.[1] ?? input.trim().match(/^[A-Za-z0-9]{40,100}$/)?.[0] ?? null;

async function psnToken(npsso: string): Promise<string> {
    const query = new URLSearchParams({ access_type: "offline", client_id: PSN_CLIENT, redirect_uri: PSN_REDIRECT, response_type: "code", scope: "psn:mobile.v2.core psn:clientapp" });
    const res = await fetch(`${PSN_AUTH}/authorize?${query}`, { headers: { Cookie: `npsso=${npsso}` }, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    const code = res.headers.get("location")?.match(/[?&]code=([^&]+)/)?.[1];
    if (!code) throw new StoreError("PlayStation did not accept that code. Sign in at playstation.com again, then copy a fresh one.");
    const signedIn = await fetch(`${PSN_AUTH}/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${PSN_BASIC}` },
        body: new URLSearchParams({ code: decodeURIComponent(code), redirect_uri: PSN_REDIRECT, grant_type: "authorization_code", token_format: "jwt" }),
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const token = signedIn.ok ? ((await signedIn.json()) as { access_token?: string }).access_token : undefined;
    if (!token) throw new Error(`PlayStation sign-in ${signedIn.status}`);
    return token;
}

type PsnGame = { name?: string; platform?: string; membership?: string; entitlementId?: string; isPreOrder?: boolean };

/** The PS4 and PS5 games on the account. Sony's list has no PS3 or Vita games. */
export async function playstationGames(npsso: string): Promise<OwnedGame[]> {
    const token = await psnToken(npsso);
    const found = new Map<string, PsnGame>();
    for (let start = 0; start < 5000; ) {
        const query = new URLSearchParams({
            operationName: "getPurchasedGameList",
            variables: JSON.stringify({ isActive: true, platform: ["ps4", "ps5"], size: PSN_PAGE, start, sortBy: "ACTIVE_DATE", sortDirection: "desc" }),
            extensions: JSON.stringify({ persistedQuery: { version: 1, sha256Hash: PSN_PURCHASED_HASH } }),
        });
        const res = await fetch(`${PSN_LIBRARY}?${query}`, { headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!res.ok) throw new Error(`PlayStation library ${res.status}`);
        const page = ((await res.json()) as { data?: { purchasedTitlesRetrieve?: { games?: PsnGame[] } } }).data?.purchasedTitlesRetrieve?.games;
        if (!page) throw new Error("PlayStation's library answered in a form this app does not know");
        const before = found.size;
        for (const g of page) found.set(g.entitlementId ?? `${g.name}|${g.platform}`, g);
        // Sony may give fewer than asked for, so only an empty or repeated page is the end.
        if (page.length === 0 || found.size === before) break;
        start += page.length;
    }
    if (found.size === 0) throw new StoreError("PlayStation lists no PS4 or PS5 games on that account.");
    return [...found.values()]
        .filter((g) => g.name && !g.isPreOrder)
        .map((g) => {
            const subscription = Boolean(g.membership && g.membership !== "NONE");
            return { name: g.name!, storeId: null, note: subscription ? "From PS Plus" : (g.platform?.toUpperCase() ?? null), subscription };
        });
}
