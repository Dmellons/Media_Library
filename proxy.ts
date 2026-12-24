// proxy.ts — runs before every page and gives it the security policy header.
import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { contentSecurityPolicy } from "@/lib/content-policy";

export function proxy(request: NextRequest) {
    const policy = contentSecurityPolicy(randomBytes(16).toString("base64"), process.env.NODE_ENV === "development");

    // Next.js reads the nonce from the request's copy and puts it on the scripts it writes.
    const headers = new Headers(request.headers);
    headers.set("Content-Security-Policy", policy);
    const response = NextResponse.next({ request: { headers } });
    response.headers.set("Content-Security-Policy", policy);
    return response;
}

export const config = {
    // Everything but the API and files, which are not pages.
    matcher: "/((?!api/|_next/static/|_next/image|favicon.ico|icon.png|apple-icon.png|manifest.webmanifest|sw.js|icons/|logos/).*)",
};
