// lib/read-json.ts — reading JSON out of what a model says.

/** The object in an answer, or null. Models wrap JSON in a code fence, or think aloud first, even when told not to. */
export function readJson(answer: string): Record<string, unknown> | null {
    const text = answer.replace(/<think>[\s\S]*?<\/think>/gi, "");
    try {
        const value: unknown = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
        return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
    } catch {
        return null;
    }
}
