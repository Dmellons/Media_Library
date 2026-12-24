// GET /api/things/csv — the household's things as a spreadsheet file.
import { getCurrentUser } from "@/lib/auth";
import { today } from "@/lib/labels";
import { CONDITIONS, csvLine } from "@/lib/owned";
import { allThings } from "@/lib/things";

export async function GET() {
    const user = await getCurrentUser();
    if (!user) return new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });
    const rows = (await allThings(user)).map((t) => [t.category, t.name, t.make, t.model, t.serial, t.year, t.condition && CONDITIONS[t.condition], t.purchaseDate, t.purchaseLocation, t.purchasePrice, t.value, t.lentTo, t.notes]);
    const lines = [["What", "Name", "Make", "Model", "Serial number", "Year", "Condition", "Bought on", "Bought at", "Price paid", "To replace", "Lent to", "Notes"], ...rows].map(csvLine);
    // The mark at the start tells Excel the letters are UTF-8.
    return new Response(`\uFEFF${lines.join("\r\n")}\r\n`, {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="things-${today()}.csv"`, "Cache-Control": "private, no-store" },
    });
}
