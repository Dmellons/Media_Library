// GET /api/read/watchlist — a read-only view of one person's library for other
// services on the network (Jarvis), in the format Watchlist's read API used.
// The caller proves itself with the READ_API_TOKEN from .env.
// docs/read-api.md describes the request and the answer.
import { NextRequest, NextResponse } from "next/server";
import { householdSubscriptions, getHousehold, readableUser, readEntries, whereFor } from "@/lib/queries";
import { checkReadToken, defaultUser, flag, isReadable, KINDS_BY_TYPE, readAnswer } from "@/lib/read-api";

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(req: NextRequest) {
    const token = checkReadToken(req.headers);
    if (token === "missing_config") return reply({ error: "The read API is not set up: READ_API_TOKEN in .env must be 16 characters or more" }, 503);
    if (token === "unauthorized") return reply({ error: "Unauthorized" }, 401);

    const params = req.nextUrl.searchParams;
    const type = (params.get("type") ?? "video").toLowerCase();
    if (!Object.hasOwn(KINDS_BY_TYPE, type)) return reply({ error: `type must be one of ${Object.keys(KINDS_BY_TYPE).join(", ")}` }, 400);
    const ref = params.get("user") || defaultUser(process.env);
    if (!ref) return reply({ error: "No user given: pass ?user= or set READ_API_DEFAULT_USER in .env" }, 400);

    try {
        // The same answer for "no such person" and "not one this token may
        // read", so the token cannot be used to find out who has an account.
        const user = await readableUser(ref);
        if (!user || !isReadable(user, process.env)) return reply({ error: "This token cannot read that user" }, 403);

        const household = await getHousehold(user.householdId);
        const region = params.get("region")?.toUpperCase();
        if (region && region !== household.region) return reply({ error: `Availability is only kept for the household's own region, ${household.region}` }, 400);

        const [entries, subscriptions] = await Promise.all([readEntries(user, KINDS_BY_TYPE[type]), householdSubscriptions(user)]);
        return reply(readAnswer({
            user: { id: user.id, name: user.name, email: user.email },
            household,
            subscriptions,
            entries,
            where: await whereFor(user, entries.map((e) => e.titleId)),
            filters: { type, enrich: flag(params.get("enrich"), true), history: flag(params.get("history"), true), library: flag(params.get("library"), false) },
        }));
    } catch (error) {
        console.error("read API:", error);
        return reply({ error: "Could not read the library" }, 500);
    }
}
