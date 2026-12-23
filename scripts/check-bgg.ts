// scripts/check-bgg.ts — says whether BGG_API_TOKEN works and whether
// BoardGameGeek's answers still read the way lib/bgg-parse.ts expects. It
// makes two requests and changes nothing.
//
//   npm run bgg:check            (searches for Wingspan)
//   npm run bgg:check -- azul
import { nearestHits, parseSearch, parseThings, rankGames } from "../lib/bgg-parse";

const BASE = process.env.BGG_BASE_URL || "https://boardgamegeek.com/xmlapi2";
const query = process.argv.slice(2).join(" ") || "wingspan";

async function read(path: string) {
    const res = await fetch(`${BASE}/${path}`, { headers: { Authorization: `Bearer ${process.env.BGG_API_TOKEN}` }, signal: AbortSignal.timeout(20_000) });
    if (res.status === 401 || res.status === 403) throw new Error(`BoardGameGeek refused the token (${res.status}).`);
    if (res.status !== 200) throw new Error(`BoardGameGeek answered ${res.status}. Try again in a minute.`);
    return res.text();
}

async function main() {
    if (!process.env.BGG_API_TOKEN) throw new Error("BGG_API_TOKEN is not set in .env.");
    const hits = parseSearch(await read(`search?${new URLSearchParams({ query, type: "boardgame,boardgameexpansion" })}`));
    console.log(`The token works. ${hits.length} names match "${query}".`);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const ids = nearestHits(query, hits, 20);
    if (ids.length === 0) return;
    const games = rankGames(query, parseThings(await read(`thing?id=${ids.join(",")}&stats=1`)));
    for (const g of games.slice(0, 5)) console.log(`- ${g.name} (${g.year ?? "?"})`, JSON.stringify(g.details));
}

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
