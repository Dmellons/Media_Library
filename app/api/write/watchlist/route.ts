// POST /api/write/watchlist — lets another service on the network (Jarvis) queue
// a title or mark one watched. It needs WRITE_API_TOKEN from .env, which must not
// be the token for reading. docs/read-api.md describes the request and the answer.
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { readableUser } from "@/lib/queries";
import { checkReadToken, defaultUser } from "@/lib/read-api";
import { carryOut } from "@/lib/write-api";
import { readWriteRequest } from "@/lib/write-request";

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(req: NextRequest) {
    const configured = process.env.WRITE_API_TOKEN ?? "";
    const token = configured.trim() === (process.env.READ_API_TOKEN ?? "").trim() ? "missing_config" : checkReadToken(req.headers, configured);
    if (token === "missing_config") return reply({ error: "Writing is not set up: WRITE_API_TOKEN in .env must be 16 characters or more, and not the same as READ_API_TOKEN" }, 503);
    if (token === "unauthorized") return reply({ error: "Unauthorized" }, 401);

    const request = readWriteRequest(await req.json().catch(() => null));
    if ("error" in request) return reply(request, 400);
    try {
        // One person's library only: the token says nothing about who is speaking.
        const ref = defaultUser(process.env);
        const user = ref && (await readableUser(ref));
        if (!user) return reply({ error: "No user is set up: set READ_API_DEFAULT_USER in .env" }, 503);
        const { status, body } = await carryOut(user, request);
        if (status === 200) revalidatePath("/", "layout");
        return reply(body, status);
    } catch (error) {
        console.error("write API:", error);
        return reply({ error: "Could not change the library" }, 500);
    }
}
