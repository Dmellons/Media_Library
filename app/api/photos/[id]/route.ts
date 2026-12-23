// GET /api/photos/[id] — a photo the household took of something it owns.
// Nobody outside the household can open it, whatever address they have.
import { getCurrentUser } from "@/lib/auth";
import { getPhoto } from "@/lib/queries";

export async function GET(_req: Request, { params }: RouteContext<"/api/photos/[id]">) {
    const user = await getCurrentUser();
    const jpeg = user && (await getPhoto(user, (await params).id));
    if (!jpeg) return new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });
    return new Response(new Uint8Array(jpeg), {
        headers: {
            "Content-Type": "image/jpeg",
            "X-Content-Type-Options": "nosniff",
            // A photo never changes. "private" keeps it out of Cloudflare's cache.
            "Cache-Control": "private, max-age=31536000, immutable",
        },
    });
}
