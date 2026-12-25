// POST /api/jobs/refresh — the daily job: refreshes tracked titles, their
// availability and the Game Pass catalogue. Called by a timer on the server
// (see deploy/README.md), which proves itself with the CRON_SECRET from .env.
import { timingSafeEqual } from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { runDailyRefresh } from "@/lib/catalog";
import { readMeanings } from "@/lib/meanings";
import { labelMoods } from "@/lib/mood-labels";

// One run at a time; a second call while one is going is turned away.
let running = false;

export async function POST(req: NextRequest) {
    const secret = process.env.CRON_SECRET ?? "";
    const given = Buffer.from(req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "");
    const expected = Buffer.from(secret);
    if (secret.length < 16 || given.length !== expected.length || !timingSafeEqual(given, expected)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (running) return NextResponse.json({ error: "Already running" }, { status: 409 });

    running = true;
    try {
        const limit = Number(req.nextUrl.searchParams.get("limit")) || undefined;
        const report = await runDailyRefresh(limit);
        // The first night has a whole library to label, far longer than the caller waits.
        after(async () => {
            const read = await readMeanings().catch((error) => console.error("Could not read what titles are about:", error));
            if (read) console.log(`Read what ${read} titles are about.`);
            const labelled = await labelMoods();
            if (labelled) console.log(`Labelled ${labelled} titles by mood.`);
        });
        return NextResponse.json(report);
    } finally {
        running = false;
    }
}
