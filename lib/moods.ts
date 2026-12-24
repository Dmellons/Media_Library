// lib/moods.ts — the moods a title can have, and reading the ones the AI server
// gives it (lib/mood-labels.ts asks). Pure functions, safe to import anywhere.

export const MOODS = {
    funny: "Funny",
    cozy: "Cosy",
    uplifting: "Uplifting",
    romantic: "Romantic",
    exciting: "Exciting",
    tense: "Tense",
    scary: "Scary",
    dark: "Dark",
    sad: "Sad",
    thoughtful: "Thoughtful",
    strange: "Strange",
    epic: "Epic",
} as const;
export type Mood = keyof typeof MOODS;
export const MOOD_KEYS = Object.keys(MOODS) as Mood[];
export const isMood = (value: unknown): value is Mood => typeof value === "string" && Object.hasOwn(MOODS, value);

/** `easy` can be followed while doing something else; `full` needs watching closely. */
export type Attention = "easy" | "normal" | "full";
export const isAttention = (value: unknown): value is Attention => value === "easy" || value === "normal" || value === "full";

/** Raise this when the prompt changes, and every title is read again. */
export const MOOD_VERSION = 1;
export type MoodLabels = { version: number; moods: Mood[]; attention: Attention };

export const MOST_MOODS = 3;

export const MOOD_FORMAT = {
    name: "moods",
    schema: {
        type: "object",
        properties: {
            moods: { type: "array", items: { type: "string", enum: MOOD_KEYS }, minItems: 1, maxItems: MOST_MOODS },
            attention: { type: "string", enum: ["easy", "normal", "full"] },
        },
        required: ["moods", "attention"],
        additionalProperties: false,
    },
};

export const MOOD_PROMPT = `You label films, shows, games and books by how they feel, so that someone can choose by mood.

moods: one to three, the strongest first, from: ${MOOD_KEYS.join(", ")}. Label how it feels to watch, play or read it, not what it is about: a comedy about a funeral is funny, not sad. Give fewer rather than add one that barely fits.
attention: "easy" if it can be followed while half watching, such as a sitcom or a light party game; "full" if it is lost on someone who looks away, such as a puzzle, a dense plot or subtle drama; otherwise "normal".

Go by the description given. If you know the title well, use that too.
Answer with JSON only: {"moods": [], "attention": ""}`;

export function moodQuestion(t: { kind: string; name: string; year: number | null; genres: string[]; overview: string | null }): string {
    return [`${t.name}${t.year ? ` (${t.year})` : ""}, ${t.kind.replace("_", " ")}`, t.genres.length && `Genres: ${t.genres.join(", ")}`, t.overview && `Description: ${t.overview.slice(0, 800)}`].filter(Boolean).join("\n");
}

export function parseMoods(answer: Record<string, unknown> | null): MoodLabels | null {
    if (!answer || !Array.isArray(answer.moods)) return null;
    const moods = [...new Set(answer.moods.filter(isMood))].slice(0, MOST_MOODS);
    if (moods.length === 0) return null;
    return { version: MOOD_VERSION, moods, attention: isAttention(answer.attention) ? answer.attention : "normal" };
}

/** What a title feels like to one person: their own word first, then the model's. */
export const moodsOf = (own: string[] | null | undefined, labels: MoodLabels | null | undefined): Mood[] => (own ? own.filter(isMood) : (labels?.moods ?? []));
