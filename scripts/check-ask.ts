// scripts/check-ask.ts — puts known questions to the AI server and says which it
// read right. Run it after loading another model or changing a prompt. It needs
// only AI_SERVER_URL (and EMBED_SERVER_URL for search by meaning), and changes nothing.
//
//   npm run ask:check
import { askModel } from "../lib/ai";
import { filterFormat, filterPrompt, PICK_FORMAT, PICK_PROMPT, pickLine, readFilter, readPicks, type AskFilter, type AskRow } from "../lib/ask";
import { MOOD_FORMAT, MOOD_PROMPT, moodQuestion, parseMoods, type Mood } from "../lib/moods";
import { HAPPENED_FORMAT, happenedPrompt, readHappened, type Happening } from "../lib/happened";
import { readRecap, RECAP_FORMAT, RECAP_PROMPT } from "../lib/recap";
import { readRulesAnswer, RULES_FORMAT, RULES_PROMPT, rulesQuestion, type BookPage, type RulesAnswer } from "../lib/rules";
import { closenessTo } from "../lib/meaning";
import { compareTexts, meaningConfigured } from "../lib/meanings";
import { readJson } from "../lib/read-json";

const GENRES = ["Action", "Adventure", "Animation", "Comedy", "Crime", "Documentary", "Drama", "Family", "Fantasy", "Horror", "Mystery", "Party Game", "Role-playing (RPG)", "Romance", "Science Fiction", "Strategy", "Thriller"];

type Rule = (f: AskFilter) => boolean;
const feels = (mood: Mood, genre: string): Rule => (f) => f.moods.includes(mood) || f.genres.includes(genre);
const QUESTIONS: [string, Record<string, Rule>][] = [
    ["Something short and funny for tonight", { funny: feels("funny", "Comedy"), short: (f) => f.maxMinutes !== null && f.maxMinutes <= 120, "ready to start": (f) => f.have === "now", unseen: (f) => f.seen === "no" }],
    ["What films do we own that we haven't watched?", { films: (f) => f.kinds.join() === "movie", owned: (f) => f.have === "own", unseen: (f) => f.seen === "no" }],
    ["A board game for four people in under an hour", { "board games": (f) => f.kinds.join() === "board_game", four: (f) => f.players === 4, "an hour": (f) => f.maxMinutes !== null && f.maxMinutes <= 60 }],
    ["Something scary from the 80s for both of us", { scary: feels("scary", "Horror"), "from 1980": (f) => f.fromYear === 1980, "to 1989": (f) => f.toYear === 1989, both: (f) => f.together }],
    ["What sci-fi shows have I finished?", { shows: (f) => f.kinds.join() === "tv", "sci-fi": (f) => f.genres.includes("Science Fiction"), finished: (f) => f.seen === "yes" }],
    ["A show I can half watch while cooking", { shows: (f) => f.kinds.join() === "tv", easy: (f) => f.attention === "easy" }],
    ["The longest movie on the shelf", { films: (f) => f.kinds.join() === "movie", longest: (f) => f.sort === "longest", owned: (f) => f.have === "own" }],
    ["Books by Le Guin", { books: (f) => f.kinds.includes("book"), author: (f) => /le guin/i.test(f.name) }],
    ["My favourite games", { games: (f) => f.kinds.includes("video_game"), loved: (f) => f.loved, "not only unseen": (f) => f.seen !== "no" }],
    ["Anything", { "no conditions": (f) => f.kinds.length + f.genres.length + f.moods.length === 0 && f.maxMinutes === null }],
];

/** Asked only with EMBED_SERVER_URL set, as in the app. */
const BY_MEANING: typeof QUESTIONS = [
    ["Something like Severance but lighter", { like: (f) => /^severance$/i.test(f.like), "not its name": (f) => f.name === "", lighter: (f) => f.moods.some((m) => m === "funny" || m === "uplifting" || m === "cozy"), "nothing dark": (f) => !f.moods.includes("dark"), "no kind": (f) => f.kinds.length === 0 }],
    ["A film about somebody lost at sea", { films: (f) => f.kinds.join() === "movie", about: (f) => /sea/i.test(f.about), "like nothing": (f) => f.like === "" }],
    ["A board game similar to Catan for three", { like: (f) => /^catan$/i.test(f.like), "board games": (f) => f.kinds.join() === "board_game", three: (f) => f.players === 3 }],
];
/** Invented stories, and which one each search must find first. */
const STORIES = [
    { name: "The Long Swim", overview: "After her boat goes down in a storm, a sailor drifts for weeks on a raft, far from any coast." },
    { name: "Second Shift", overview: "Employees of a strange company cannot recall at home what they did at work, and begin to ask why." },
    { name: "Crust", overview: "A baker enters a village cake contest against her own mother." },
    { name: "Vault Nine", overview: "Six thieves have one night to empty the safest bank in Europe." },
];
const SEARCHES: [string, string][] = [["somebody lost at sea", "The Long Swim"], ["robbing a bank", "Vault Nine"], ["office workers with missing memories", "Second Shift"], ["cooking", "Crust"]];

const MOODS: [Parameters<typeof moodQuestion>[0], Mood][] = [
    [{ kind: "movie", name: "Airplane!", year: 1980, genres: ["Comedy"], overview: "A nervous former pilot must land a plane after the crew fall ill." }, "funny"],
    [{ kind: "movie", name: "Alien", year: 1979, genres: ["Horror", "Science Fiction"], overview: "The crew of a spaceship answer a distress call and bring something back." }, "scary"],
    [{ kind: "movie", name: "Paddington", year: 2014, genres: ["Family", "Comedy"], overview: "A young bear from Peru finds a home with a London family." }, "cozy"],
];

/** What somebody says happened, on a Thursday, and what must be read from it. */
const TODAY = "2026-12-24";
const HAPPENED: [string, (events: Happening[]) => boolean][] = [
    ["We finished Shōgun last night, and I won at Catan against Sam and Robin", ([show, game]) =>
        /sh[oō]gun/i.test(show?.title) && show.outcome === "finished" && show.date === "2026-12-23" && game?.kind === "board_game" && /catan/i.test(game.title) && game.winners.join() === "Alex" && game.players.length === 3],
    ["watched two episodes of Severance", ([e]) => e?.title === "Severance" && e.kind === "tv" && e.outcome === "some" && e.episodes === 2 && e.episode === null],
    ["Up to season 2 episode 5 of The Bear", ([e]) => /bear/i.test(e?.title) && e.season === 2 && e.episode === 5],
    ["gave up on Dune, the book. 4 out of 10", ([e]) => e?.title === "Dune" && e.kind === "book" && e.outcome === "stopped" && e.rating === 4],
    ["Paddington 2 on Sunday, 9/10", ([e]) => e?.title === "Paddington 2" && e.kind === "movie" && e.outcome === "finished" && e.rating === 9 && e.date === "2026-12-20" && e.episode === null],
    ["Had pizza and went to bed", (events) => events.length === 0],
];

async function timed(what: string, work: () => Promise<string>) {
    const started = Date.now();
    const result = await work().catch((error) => `failed: ${error instanceof Error ? error.message : error}`);
    console.log(`${((Date.now() - started) / 1000).toFixed(1)} s  ${what}: ${result}`);
}

// An invented game, with one rule that real games of its kind do not have.
const RULEBOOK = [
    "Setup. Give each player seven cards and place the lantern in the middle of the table.",
    "Your turn. Draw two cards, then play one. You may trade cards with other players only while you hold the lantern.",
    "End of the game. When the deck runs out, everybody plays one last turn. The player with the fewest cards wins. If two are level, they share the win.",
].map((text, i): BookPage => ({ rulebookId: "r", book: "Lanterns", page: i + 1, text }));
const RULES: [string, (a: RulesAnswer) => boolean][] = [
    ["Can I trade cards whenever I like?", (a) => a.found && /^no/i.test(a.answer) && a.quotes[0]?.page === 2],
    ["Who wins a tie?", (a) => a.found && /share/i.test(a.answer) && a.quotes[0]?.page === 3],
    ["Can we play with teams?", (a) => !a.found],
];
const STORY = "Season 1, episode 1: Mara takes over her late father's lighthouse and finds his logbook has a page torn out.\nSeason 1, episode 2: Mara learns that her brother Tom has the missing page. He refuses to show it and leaves on the night ferry.";

async function main() {
    if (!process.env.AI_SERVER_URL) throw new Error("AI_SERVER_URL is not set in .env.");
    const byMeaning = meaningConfigured();
    if (!byMeaning) console.log("EMBED_SERVER_URL is not set, so search by meaning is not checked.");
    const prompt = filterPrompt(GENRES, new Date().getFullYear(), byMeaning);
    const questions = [...QUESTIONS, ...(byMeaning ? BY_MEANING : [])];
    let wrong = 0;
    for (const [question, rules] of questions) {
        await timed(question, async () => {
            const f = readFilter(readJson(await askModel(prompt, question, { format: filterFormat(GENRES, byMeaning), maxTokens: 400, temperature: 0 })), GENRES);
            const missed = f ? Object.entries(rules).filter(([, rule]) => !rule(f)).map(([name]) => name) : ["everything"];
            if (missed.length > 0) wrong++;
            return missed.length > 0 ? `MISSED ${missed.join(", ")} in ${JSON.stringify(f)}` : "right";
        });
    }
    const searches = byMeaning ? SEARCHES : [];
    for (const [words, right] of searches) {
        await timed(`Meaning: ${words}`, async () => {
            const { looked, titles } = await compareTexts(words, STORIES);
            const best = [...closenessTo([looked], new Map(titles.map((v, i) => [STORIES[i].name, v])))].sort((a, b) => b[1] - a[1]);
            if (best[0]?.[0] !== right) wrong++;
            return `${best[0]?.[0] === right ? "right" : `MISSED ${right}`}, ${best.map(([name, n]) => `${name} ${n.toFixed(2)}`).join(", ")}`;
        });
    }
    for (const [said, right] of HAPPENED) {
        await timed(said, async () => {
            const events = readHappened(readJson(await askModel(happenedPrompt("Alex", ["Alex", "Sam"], TODAY), said, { format: HAPPENED_FORMAT, maxTokens: 900, temperature: 0 })), TODAY);
            if (events && right(events)) return "right";
            wrong++;
            return `MISSED in ${JSON.stringify(events)}`;
        });
    }
    for (const [title, mood] of MOODS) {
        await timed(`Mood of ${title.name}`, async () => {
            const labels = parseMoods(readJson(await askModel(MOOD_PROMPT, moodQuestion(title), { format: MOOD_FORMAT, maxTokens: 120, temperature: 0 })));
            const right = labels?.moods.includes(mood);
            if (!right) wrong++;
            return `${right ? "right" : `MISSED ${mood}`}, ${labels?.moods.join(", ")} (${labels?.attention})`;
        });
    }
    for (const [question, right] of RULES) {
        await timed(`Rules: ${question}`, async () => {
            const a = readRulesAnswer(readJson(await askModel(RULES_PROMPT, rulesQuestion(question, RULEBOOK), { format: RULES_FORMAT, maxTokens: 700, temperature: 0 })), RULEBOOK);
            if (a && right(a)) return `right: ${a.answer}`;
            wrong++;
            return `MISSED in ${JSON.stringify(a)}`;
        });
    }
    await timed("Where were we?", async () => {
        const r = readRecap(readJson(await askModel(RECAP_PROMPT, STORY, { format: RECAP_FORMAT, maxTokens: 700, temperature: 0.2 })));
        if (!r || !/mara/i.test(r.recap) || !/tom|brother/i.test(`${r.recap} ${r.last}`)) wrong++;
        return r ? `${r.recap} / ${r.last}` : "nothing";
    });
    const rows = MOODS.map(([t]): AskRow & { overview: string | null } => ({ ...t, id: t.name, kind: "movie", runtimeMinutes: 95, details: {}, moods: [], attention: null, status: null, rating: null, isFavorite: false, others: [], owned: true, ready: true }));
    await timed("Choosing something silly", async () => {
        const picks = readPicks(readJson(await askModel(PICK_PROMPT, `They asked: something silly\n\n${rows.map(pickLine).join("\n")}`, { format: PICK_FORMAT, maxTokens: 700, temperature: 0.3 })), rows.length);
        if (rows[picks[0]?.at]?.name !== "Airplane!") wrong++;
        return picks.map((p) => `${rows[p.at].name} (${p.reason})`).join("; ") || "nothing";
    });
    console.log(wrong === 0 ? "\nAll right." : `\n${wrong} of ${questions.length + searches.length + HAPPENED.length + MOODS.length + RULES.length + 2} were not right.`);
    if (wrong > 0) process.exitCode = 1;
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
});
