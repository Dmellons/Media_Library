// scripts/fake-tmdb.mjs — a stand-in for TMDB, for IGDB and for UPCitemdb's
// barcode lookup, for trying search, title pages and scanning where the real
// ones cannot be reached. Names and plots in it are invented. Start it, then
// run the app with TMDB_BASE_URL=http://localhost:4010/3, any
// TMDB_READ_ACCESS_TOKEN, IGDB_BASE_URL=http://localhost:4010/igdb, any
// IGDB_CLIENT_ID and IGDB_CLIENT_SECRET, AI_SERVER_URL=http://localhost:4010/ai,
// OMDB_BASE_URL=http://localhost:4010/omdb, any OMDB_API_KEY, and
// UPCITEMDB_BASE_URL=http://localhost:4010.
//
//   node scripts/fake-tmdb.mjs
import { createServer } from "node:http";

const provider = (id, name) => ({ provider_id: id, provider_name: name, logo_path: null, display_priorities: { US: id } });
const PROVIDERS = [provider(8, "Netflix"), provider(1899, "Max"), provider(15, "Hulu"), provider(337, "Disney Plus"), provider(2, "Apple TV"), provider(9, "Amazon Prime Video")];
const TITLES = {
    "movie/603": { title: "The Matrix", release_date: "1999-03-31", runtime: 136, flatrate: [1899] },
    "movie/604": { title: "The Matrix Reloaded", release_date: "2003-05-15", runtime: 138, flatrate: [8, 1899], rent: [2] },
    "movie/624860": { title: "The Matrix Resurrections", release_date: "2021-12-16", runtime: 148, flatrate: [15] },
    "tv/1396": { name: "Breaking Bad", first_air_date: "2008-01-20", number_of_seasons: 2, number_of_episodes: 20, seasons: [{ season_number: 0, episode_count: 3 }, { season_number: 1, episode_count: 7 }, { season_number: 2, episode_count: 13 }], episode_run_time: [47], status: "Ended", flatrate: [8] },
};
TITLES["movie/693134"] = { title: "Dune: Part Two", release_date: "2024-02-27", runtime: 166, flatrate: [1899] };
TITLES["tv/126308"] = { name: "Shōgun", first_air_date: "2024-02-27", number_of_seasons: 2, number_of_episodes: 12, seasons: [{ season_number: 0, episode_count: 2 }, { season_number: 1, episode_count: 10 }, { season_number: 2, episode_count: 2 }], episode_run_time: [], status: "Returning Series", flatrate: [15] };

// What the suggestions are drawn from: every title is "similar" to these.
const SIMILAR = [
    ["movie", 264660, "Ex Machina", 2015, [878, 18], 8], ["movie", 17431, "Moon", 2009, [878, 18], 15], ["movie", 62, "2001: A Space Odyssey", 1968, [878], 1899], ["movie", 157336, "Interstellar", 2014, [12, 18, 878], 337],
    ["movie", 300668, "Annihilation", 2018, [878, 27], 9], ["movie", 9999001, "Not Out Yet", 2099, [878], 8], ["movie", 603, "The Matrix", 1999, [28, 878], 1899], ["movie", 686, "Contact", 1997, [18, 878], 8],
    ["tv", 63639, "The Expanse", 2015, [18, 10765], 9], ["tv", 70523, "Dark", 2017, [80, 10765], 8], ["tv", 87739, "The Queen's Gambit", 2020, [18], 8], ["tv", 1396, "Breaking Bad", 2008, [18, 80], 8],
];
for (const [kind, id, name, year, , on] of SIMILAR) TITLES[`${kind}/${id}`] ??= kind === "movie" ? { title: name, release_date: `${year}-03-01`, runtime: 118, flatrate: [on] } : { name, first_air_date: `${year}-03-01`, number_of_seasons: 1, number_of_episodes: 8, seasons: [{ season_number: 1, episode_count: 8 }], episode_run_time: [52], status: "Ended", flatrate: [on] };
const recommendations = (self) => SIMILAR.filter(([kind, id]) => `${kind}/${id}` !== self).map(([kind, id, name, year, genre_ids]) => ({ id, media_type: kind, ...(kind === "movie" ? { title: name, release_date: `${year}-03-01` } : { name, first_air_date: `${year}-03-01` }), genre_ids, vote_average: 7.9, vote_count: 5000 }));
/** The AI server's answer: two real titles, one in the seeded library, one invented, wrapped the way models wrap things. */
const AI_ANSWER = '```json\n' + JSON.stringify({ suggestions: [
    { title: "Moon", type: "movie", year: 2009, reason: "A quiet, short space story you can finish in one evening." },
    { title: "The Matrix", type: "movie", year: 1999, reason: "Already in the library, so it should be dropped." },
    { title: "A Film Nobody Made", type: "movie", year: 2011, reason: "Invented, so it should be dropped." },
    { title: "Dark", type: "tv", year: 2017, reason: "A slow mystery that rewards paying attention." },
    { title: "Hollow Knight", type: "game", year: 2020, reason: "Lonely, beautiful and easy to play in short sittings." },
] }) + '\n```';

const people = (n) => Array.from({ length: n }, (_, i) => ({ name: `Actor Number${i + 1}`, order: i, profile_path: i % 4 === 3 ? null : `/face${i}.jpg` }));
const VIDEOS = { results: [{ site: "YouTube", type: "Trailer", official: true, name: "Official Trailer", key: "stand-in1" }, { site: "YouTube", type: "Teaser", official: true, name: "Teaser", key: "stand-in2" }] };
const IMAGES = { backdrops: Array.from({ length: 4 }, (_, i) => ({ file_path: `/still${i}.jpg`, iso_639_1: null })) };
/** OMDb's scores, by IMDb id: the stand-in film has one and the show does not. */
const OMDB = { tt0000001: [{ Source: "Internet Movie Database", Value: "8.7/10" }, { Source: "Rotten Tomatoes", Value: "83%" }] };
const EXTRAS = {
    movie: {
        tagline: "A stand-in tagline.", original_language: "en", production_countries: [{ iso_3166_1: "US" }], production_companies: [{ name: "Stand-in Pictures" }, { name: "Second Studio" }],
        belongs_to_collection: { name: "Stand-in Collection" }, budget: 63000000, revenue: 463517383, vote_average: 8.217, vote_count: 26012, imdb_id: "tt0000001", homepage: "", videos: VIDEOS, images: IMAGES,
        credits: { cast: people(9).map((p, i) => ({ ...p, character: `Character ${i + 1}` })), crew: [{ name: "Dana Director", job: "Director" }, { name: "Wren Writer", job: "Screenplay" }, { name: "Mo Music", job: "Original Music Composer" }] },
        release_dates: { results: [{ iso_3166_1: "US", release_dates: [{ type: 5, certification: "NR" }, { type: 3, certification: "R" }] }] },
    },
    tv: {
        tagline: "", original_language: "ja", origin_country: ["US", "JP"], production_companies: [{ name: "Stand-in Television" }], networks: [{ name: "Example Network" }], created_by: [{ name: "Casey Creator" }, { name: "Robin Creator" }],
        vote_average: 8.4, vote_count: 1203, external_ids: { imdb_id: "tt0000002" }, homepage: "https://example.com/show", videos: VIDEOS, images: IMAGES, last_air_date: "2024-04-23",
        next_episode_to_air: { season_number: 2, episode_number: 1, name: "A Return", air_date: "2099-01-05" },
        aggregate_credits: { cast: people(9).map((p, i) => ({ ...p, roles: [{ character: `Character ${i + 1}`, episode_count: 10 - i }], total_episode_count: 10 - i })) },
        content_ratings: { results: [{ iso_3166_1: "US", rating: "TV-MA" }] },
    },
};
const seasonsOf = (t) => t.seasons?.map((s) => ({ name: s.season_number ? `Season ${s.season_number}` : "Specials", overview: s.season_number ? "A stand-in season overview." : "", air_date: `${2023 + s.season_number}-02-27`, poster_path: null, ...s }));
const episodesOf = (season) => Array.from({ length: season.episode_count }, (_, i) => ({
    episode_number: i + 1, name: i === 4 ? "An Episode With a Rather Longer Name Than the Others" : `Stand-in Episode ${i + 1}`, overview: "A stand-in synopsis, long enough to wrap onto a second line on a phone.",
    air_date: season.season_number === 2 ? (i ? null : "2099-01-05") : `2024-03-${String(i + 1).padStart(2, "0")}`, runtime: 52 + i, still_path: `/still${i}.jpg`, episode_type: i + 1 === season.episode_count ? "finale" : "standard", vote_average: 8.1, vote_count: 40,
    crew: [{ name: "Dana Director", job: "Director" }, { name: "Wren Writer", job: "Writer" }], guest_stars: [{ name: "Gale Guest", character: "The Visitor", order: 1, profile_path: null }],
}));

const game = (id, name) => ({
    id, name, summary: "A stand-in summary.", storyline: "A stand-in storyline.\n\nWith a second paragraph.", first_release_date: 1600300800, cover: { image_id: "cover" }, genres: [{ name: "Indie" }, { name: "Role-playing (RPG)" }], platforms: [{ name: "PC (Microsoft Windows)" }, { name: "Nintendo Switch" }],
    total_rating: 91.6, total_rating_count: 1510, url: "https://www.igdb.com/games/stand-in", involved_companies: [{ developer: true, publisher: true, company: { name: "Example Games" } }, { developer: false, publisher: true, company: { name: "Example Publishing" } }],
    game_modes: [{ name: "Single player" }], player_perspectives: [{ name: "Bird view / Isometric" }], themes: [{ name: "Action" }, { name: "Fantasy" }], collections: [{ name: "Stand-in Series" }], game_engines: [{ name: "Example Engine" }], dlcs: [{ name: "The Stand-in Expansion" }],
    age_ratings: [{ organization: { name: "ESRB" }, rating_category: { rating: "T" } }, { organization: { name: "PEGI" }, rating_category: { rating: "12" } }],
    release_dates: [{ date: 1600300800, platform: { name: "PC (Microsoft Windows)" } }, { date: 1600300800, platform: { name: "Nintendo Switch" } }, { date: 1628812800, platform: { name: "Xbox Series X|S" } }],
    screenshots: [{ image_id: "shot1" }, { image_id: "shot2" }, { image_id: "shot3" }], videos: [{ name: "Launch Trailer", video_id: "stand-in3" }], websites: [{ url: "https://example.com/game", type: { type: "Official Website" } }, { url: "https://store.steampowered.com/app/1", type: { type: "Steam" } }],
});
const GAMES = [game(113112, "Hades"), game(17000, "Stardew Valley"), ...["Hollow Knight", "Dead Cells", "Outer Wilds", "Disco Elysium", "Divinity: Original Sin II", "Slay the Spire"].map((name, i) => game(900001 + i, name))];
/** Enough of IGDB's query language for lib/igdb.ts: a search, or a game by id. */
function igdb(endpoint, query) {
    if (endpoint === "oauth2/token") return { access_token: "stand-in", expires_in: 3600 };
    const id = Number(query.match(/where (?:game_)?id = \(?(\d+)/)?.[1]);
    if (endpoint === "game_time_to_beats") return id === 113112 ? [{ id: 1, hastily: 72000, normally: 90000, completely: 340000 }] : [];
    if (query.includes("similar_games")) {
        const ids = query.match(/id = \(([\d,]+)\)/)[1].split(",").map(Number);
        return ids.map((from) => ({ id: from, similar_games: GAMES.filter((g) => g.id !== from) }));
    }
    const wanted = query.match(/search "([^"]*)"/)?.[1].toLowerCase();
    return GAMES.filter((g) => (wanted === undefined ? g.id === id : g.name.toLowerCase().includes(wanted)));
}

const providersOf = (t) => ({
    results: { US: { flatrate: (t.flatrate ?? []).map((id) => PROVIDERS.find((p) => p.provider_id === id)), rent: (t.rent ?? []).map((id) => PROVIDERS.find((p) => p.provider_id === id)) } },
});

const PRODUCTS = {
    "0883929543236": { title: "The Matrix (4K Ultra HD + Blu-ray + Digital)", category: "Media > DVDs & Videos" },
    "0012569828708": { title: "The Matrix Reloaded [Blu-ray]", category: "Media > DVDs & Videos" },
    "0711719541028": { title: "Hades - PlayStation 5", category: "Video Games" },
    "0630509627475": { title: "Wingspan Board Game", category: "Toys & Games > Games > Board Games" },
};

createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/igdb/")) {
        let query = "";
        for await (const chunk of req) query += chunk;
        return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(igdb(url.pathname.slice(6), query)));
    }
    if (url.pathname === "/ai/v1/models") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "stand-in-model" }] }));
    if (url.pathname === "/ai/v1/chat/completions") {
        let body = "";
        for await (const chunk of req) body += chunk;
        const [system, user] = JSON.parse(body).messages;
        console.log(`--- asked: ${user.content}\n${system.content}`);
        if (/break/i.test(user.content)) return res.writeHead(500).end();
        return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content: AI_ANSWER } }] }));
    }
    if (url.pathname === "/omdb/") {
        return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ Response: "True", Ratings: OMDB[url.searchParams.get("i")] ?? [] }));
    }
    if (url.pathname === "/prod/trial/lookup") {
        const code = (url.searchParams.get("upc") ?? "").padStart(13, "0");
        const product = PRODUCTS[code];
        res.writeHead(product ? 200 : 404, { "content-type": "application/json" });
        return res.end(JSON.stringify(product ? { code: "OK", total: 1, items: [{ ean: code, ...product }] } : { code: "INVALID_UPC" }));
    }
    const path = url.pathname.replace(/^\/3\//, "");
    const send = (body, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

    const find = path.match(/^find\/(\w+)$/);
    if (find) return send({ movie_results: find[1] === "tt0234215" ? [{ id: 604 }] : [], tv_results: find[1] === "81189" ? [{ id: 1396 }] : [] });
    if (path === "search/multi") {
        const q = (url.searchParams.get("query") ?? "").toLowerCase();
        return send({
            results: Object.entries(TITLES)
                .filter(([, t]) => (t.title ?? t.name).toLowerCase().includes(q))
                .map(([key, t]) => ({ id: Number(key.split("/")[1]), media_type: key.split("/")[0], title: t.title, name: t.name, release_date: t.release_date, first_air_date: t.first_air_date, poster_path: null, overview: "A stand-in overview." })),
        });
    }
    const similar = path.match(/^((?:movie|tv)\/\d+)\/recommendations$/);
    if (similar) return send({ results: recommendations(similar[1]) });
    if (/^watch\/providers\/(movie|tv)$/.test(path)) return send({ results: PROVIDERS });
    const watch = path.match(/^((?:movie|tv)\/\d+)\/watch\/providers$/);
    if (watch && TITLES[watch[1]]) return send(providersOf(TITLES[watch[1]]));
    const season = path.match(/^(tv\/\d+)\/season\/(\d+)$/);
    const listed = season && seasonsOf(TITLES[season[1]] ?? {})?.find((s) => s.season_number === Number(season[2]));
    if (listed) return send({ ...listed, episodes: episodesOf(listed) });
    if (TITLES[path]) {
        const t = TITLES[path];
        return send({ ...EXTRAS[path.split("/")[0]], ...t, seasons: seasonsOf(t), overview: "A stand-in overview.", genres: [{ name: "Science Fiction" }], poster_path: null, backdrop_path: null, "watch/providers": providersOf(t) });
    }
    send({ status_message: "Not found" }, 404);
}).listen(4010, () => console.log("Stand-in TMDB on http://localhost:4010/3"));
