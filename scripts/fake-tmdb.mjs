// scripts/fake-tmdb.mjs — a stand-in for TMDB, for IGDB and for UPCitemdb's
// barcode lookup, for trying search, title pages and scanning where the real
// ones cannot be reached. Names and plots in it are invented. Start it, then
// run the app with TMDB_BASE_URL=http://localhost:4010/3, any
// TMDB_READ_ACCESS_TOKEN, IGDB_BASE_URL=http://localhost:4010/igdb, any
// IGDB_CLIENT_ID and IGDB_CLIENT_SECRET, AI_SERVER_URL=http://localhost:4010/ai,
// EMBED_SERVER_URL=http://localhost:4010/embed,
// OMDB_BASE_URL=http://localhost:4010/omdb, any OMDB_API_KEY, and
// UPCITEMDB_BASE_URL=http://localhost:4010. For importing games, also
// STEAM_BASE_URL=http://localhost:4010/steam with any STEAM_API_KEY (profiles:
// "stand-in", or "private" for one that shows nothing), and
// PSN_BASE_URL=http://localhost:4010/psn (any code of 64 letters and digits;
// one starting with "bad" is refused). For board games, set
// BGG_BASE_URL=http://localhost:4010/bgg and any BGG_API_TOKEN. For books and
// comics, OPENLIBRARY_BASE_URL=http://localhost:4010/openlibrary,
// METRON_BASE_URL=http://localhost:4010/metron and any METRON_API_TOKEN. For Lego,
// REBRICKABLE_BASE_URL=http://localhost:4010/rebrickable (a few real set numbers).
//
//   node scripts/fake-tmdb.mjs
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";

const provider = (id, name) => ({ provider_id: id, provider_name: name, logo_path: null, display_priorities: { US: id } });
const PROVIDERS = [provider(8, "Netflix"), provider(1899, "Max"), provider(15, "Hulu"), provider(337, "Disney Plus"), provider(2, "Apple TV"), provider(9, "Amazon Prime Video"), provider(538, "Plex")];
const TITLES = {
    "movie/603": { title: "The Matrix", release_date: "1999-03-31", runtime: 136, flatrate: [1899] },
    "movie/604": { title: "The Matrix Reloaded", release_date: "2003-05-15", runtime: 138, flatrate: [8, 1899], rent: [2] },
    "movie/624860": { title: "The Matrix Resurrections", release_date: "2021-12-16", runtime: 148, flatrate: [15, 538] },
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

/** What it "reads" on photos of covers, whatever they show: each in turn, then round again. */
const COVERS = [
    { title: "The Matrix", type: "movie", format: "4K Ultra HD", platform: "", year: 1999, edition: "Steelbook" },
    { title: "Hades", type: "video_game", format: "", platform: "Nintendo Switch", year: null, edition: "" },
    { title: "Wingspan", type: "board_game", format: "", platform: "", year: 2019, edition: "" },
    { title: "" },
    "blind",
    { title: "The Glass Orchard", type: "book", format: "Paperback", year: 1998, edition: "", author: "Nora Example", number: "" },
    { title: "Starfall", type: "comic", format: "Single issue", year: 2012, edition: "", author: "", number: "3" },
    { title: "Bugatti Chiron", type: "lego", format: "", platform: "", year: null, edition: "", author: "", number: "42083" },
];
/** What it "reads" on any photo of a shelf. */
const SPINES = [
    { title: "The Matrix", type: "movie", format: "Blu-ray", platform: "", author: "", number: "" },
    { title: "Dune: Part Two", type: "movie", format: "", platform: "", author: "", number: "" },
    { title: "The Glass Orchard", type: "book", format: "Hardcover", platform: "", author: "Nora Example", number: "" },
    { title: "No Such Film", type: "movie", format: "DVD", platform: "", author: "", number: "" },
];
let cover = 0;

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
const on = (id, name, year, ...platforms) => ({ ...game(id, name), first_release_date: Date.UTC(year, 5, 1) / 1000, platforms: platforms.map((p) => ({ name: p })) });
const PC = "PC (Microsoft Windows)";
const GAMES = [
    game(113112, "Hades"), game(17000, "Stardew Valley"),
    on(119171, "Baldur's Gate 3", 2023, PC, "PlayStation 5"), on(26226, "Celeste", 2018, PC, "Nintendo Switch"),
    on(71, "Portal", 2007, PC), on(72, "Portal 2", 2011, PC), on(1942, "Control", 2019, PC, "PlayStation 4", "Xbox One"),
    on(549, "God of War", 2005, "PlayStation 2", "PlayStation 3"), on(19560, "God of War", 2018, "PlayStation 4", PC),
    on(974, "Resident Evil 4", 2005, "Nintendo GameCube", "PlayStation 4", PC), on(132181, "Resident Evil 4", 2023, "PlayStation 4", "PlayStation 5", PC),
    on(103281, "Halo Infinite", 2021, "Xbox One", "Xbox Series X|S", PC), on(119388, "Metroid Dread", 2021, "Nintendo Switch"), on(119133, "Elden Ring", 2022, "PlayStation 4", "PlayStation 5", PC),
    ...["Hollow Knight", "Dead Cells", "Outer Wilds", "Disco Elysium", "Divinity: Original Sin II", "Slay the Spire"].map((name, i) => game(900001 + i, name)),
];
/** Steam apps IGDB has linked: an app id, its game, and that game's type or the game it is an edition of. */
const LINKED = { 1145360: { id: 113112 }, 413150: { id: 17000 }, 400: { id: 71 }, 620: { id: 72 }, 504230: { id: 26226 }, 870780: { id: 99001, version_parent: 1942 }, 555: { id: 99002, game_type: 1 } };
const STEAM_GAMES = [
    [1145360, "Hades", 5400], [413150, "Stardew Valley", 60], [400, "Portal", 300], [620, "Portal 2", 0], [504230, "Celeste", 20], [870780, "Control Ultimate Edition", 1250],
    [555, "A Linked Expansion", 0], [1086940, "Baldur's Gate 3", 7000], [2050650, "Resident Evil 4", 900], [999, "Some Unlisted Demo", 0],
].map(([appid, name, playtime_forever]) => ({ appid, name, playtime_forever }));
const PSN_GAMES = [
    ["God of War", "ps4", "NONE"], ["Resident Evil 4", "ps5", "NONE"], ["ELDEN RING PS4 & PS5", "ps4", "NONE"], ["ELDEN RING PS4 & PS5", "ps5", "NONE"], ["Hades II Fan Theme App", "ps4", "NONE"], ["Control: Ultimate Edition", "ps5", "PS_PLUS"],
].map(([name, platform, membership], i) => ({ name, platform, membership, entitlementId: `E${i}`, isPreOrder: false }));

/** Enough of IGDB's query language for lib/igdb.ts: a search, or a game by id. */
function igdb(endpoint, query) {
    if (endpoint === "oauth2/token") return { access_token: "stand-in", expires_in: 3600 };
    if (endpoint === "external_games") {
        if (!query.includes("external_game_source = 1 ")) return [];
        return [...query.matchAll(/"(\d+)"/g)].filter(([, uid]) => LINKED[uid]).map(([, uid]) => ({ uid, game: { game_type: 0, ...LINKED[uid] } }));
    }
    const id = Number(query.match(/where (?:game_)?id = \(?(\d+)/)?.[1]);
    if (endpoint === "game_time_to_beats") return id === 113112 ? [{ id: 1, hastily: 72000, normally: 90000, completely: 340000 }] : [];
    if (query.includes("similar_games")) {
        const ids = query.match(/id = \(([\d,]+)\)/)[1].split(",").map(Number);
        return ids.map((from) => ({ id: from, similar_games: GAMES.filter((g) => g.id !== from) }));
    }
    const list = query.match(/where id = \(([\d,]+)\)/)?.[1].split(",").map(Number);
    if (list) return GAMES.filter((g) => list.includes(g.id));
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
    "0681706711003": { title: "Z-Man Games Pandemic - A Cooperative Strategy Board Game for Ages 8+", category: "Toys & Games > Games > Board Games" },
    "0673419357500": { title: "LEGO Icons Galaxy Explorer 10497 Building Kit for Adults (1,254 Pieces)", category: "Toys & Games > Toys > Building Toys" },
};

/** Rebrickable's files. The pictures' addresses are made up, so none show unless a test answers for them. */
const picture = (num) => `https://cdn.rebrickable.com/media/sets/${num}.jpg`;
const LEGO_FILES = {
    themes: "id,name,parent_id\n158,Star Wars,\n171,Ultimate Collector Series,158\n721,Icons,\n1,Technic,\n501,Gear,\n",
    sets: `set_num,name,year,theme_id,num_parts,img_url\n${[
        ["10179-1", '"Millennium Falcon, UCS"', 2007, 171, 5197], ["75192-1", "Millennium Falcon", 2017, 171, 7541], ["75257-1", "Millennium Falcon", 2019, 158, 1353], ["75313-1", "AT-AT", 2021, 171, 6785],
        ["10497-1", "Galaxy Explorer", 2022, 721, 1254], ["497-1", "Galaxy Explorer", 1979, 721, 338], ["42083-1", "Bugatti Chiron", 2018, 1, 3599], ["42143-1", "Ferrari Daytona SP3", 2022, 1, 3778], ["853951-1", "Galaxy Explorer Key Chain", 2019, 501, 0],
    ].map(([num, ...rest]) => [num, ...rest, picture(num)].join(",")).join("\n")}\n`,
};
/** What it "reads" on photos of Lego boxes, each in turn: a clear box, a number with a digit wrong, and nothing. */
const LEGO_BOXES = [
    { number: "75192", title: "Millennium Falcon", theme: "Star Wars", pieces: 7541 },
    { number: "42083", title: "Galaxy Explorer", theme: "Icons", pieces: null },
    { number: "", title: "", theme: "", pieces: null },
];
let legoBox = 0;

// BoardGameGeek. Search for "busy" to have it answer "ask again" once, or "down" to have it fail.
const BOARD_GAMES = [
    // id, name, year, players, best with, minutes, weight, votes, [the game it expands]
    [266192, "Wingspan", 2019, [1, 5], [3], [40, 70], 2.48, 110000], [290448, "Wingspan: European Expansion", 2019, [1, 5], [3], [40, 70], 2.5, 16000, "Wingspan"],
    [178900, "Codenames", 2015, [2, 8], [6, 8], [15, 15], 1.26, 95000], [30549, "Pandemic", 2008, [2, 4], [4], [45, 45], 2.4, 130000], [230802, "Azul", 2017, [2, 4], [2], [30, 45], 1.77, 90000],
    [174430, "Gloomhaven", 2017, [1, 4], [3], [60, 120], 3.9, 65000], [900, "Wingspan Fan Edition", 2021, [2, 2], [], [0, 0], 0, 3], [901, "Pandemic: The Busy Down Edition", 2020, [2, 4], [], [30, 30], 1.5, 12],
];
let busy = false;
let collecting = false;
const escape = (text) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
function bggThing([id, name, year, players, best, minutes, weight, votes, expands]) {
    const counts = Array.from({ length: players[1] }, (_, i) => i + 1);
    const link = (type, value, more = "") => `<link type="boardgame${type}" id="1" value="${escape(value)}" ${more}/>`;
    return `<item type="boardgame${expands ? "expansion" : ""}" id="${id}"><name type="primary" sortindex="1" value="${escape(name)}"/><description>A stand-in description.&amp;#10;&amp;#10;With a second paragraph &amp;mdash; long enough to wrap onto another line on a phone.</description>
<yearpublished value="${year}"/><minplayers value="${players[0]}"/><maxplayers value="${players[1]}"/><poll name="suggested_numplayers" totalvotes="99">${counts.map((n) => `<results numplayers="${n}"><result value="Best" numvotes="${best.includes(n) ? 60 : 5}"/><result value="Recommended" numvotes="30"/><result value="Not Recommended" numvotes="${n === 1 ? 50 : 4}"/></results>`).join("")}</poll>
<playingtime value="${minutes[1]}"/><minplaytime value="${minutes[0]}"/><maxplaytime value="${minutes[1]}"/><minage value="10"/>${link("category", "Animals")}${link("category", "Card Game")}${link("mechanic", "Hand Management")}${link("mechanic", "Set Collection")}
${expands ? link("expansion", expands, 'inbound="true"') : link("expansion", `${name}: A Stand-in Expansion`)}${link("designer", "Dana Designer")}${link("artist", "Ari Artist")}${link("artist", "Bo Brush")}${link("publisher", "Example Games")}
<statistics page="1"><ratings><usersrated value="${votes}"/><average value="8.04"/><ranks><rank type="subtype" id="1" name="boardgame" value="37"/></ranks><averageweight value="${weight}"/></ratings></statistics></item>`;
}

// Open Library and Metron. Search either for "down" to have it fail.
const BOOKS = [
    // work, title, author, year, subjects, pages, [isbn, format]...
    ["OL100W", "The Glass Orchard", "Nora Example", 1998, ["Fiction, fantasy, general", "Orchards", "Magic"], 412, ["9780000001009", "Mass Market Paperback"], ["9780000001016", "Hardcover"]],
    ["OL101W", "A Short Walk Home", "Tom Placeholder", 2015, ["Biography", "Memoirs"], 208, ["9780000001108", null]],
    ["OL102W", "Starfall, Volume One", "Wren Writer", 2013, ["Comic books, strips", "Graphic novels", "Science fiction"], 160, ["9780000001207", "Paperback"]],
    ["OL103W", "Starfall: The Making of a Universe", "Dana Essayist", 2019, ["Art", "Design", "Science fiction, history and criticism"], 256, ["9780000001306", "Hardcover"]],
];
const olDoc = ([id, title, author, year, subject, pages, ...editions], isbn) => ({
    key: `/works/${id}`, title, author_name: [author], first_publish_year: year, subject, number_of_pages_median: pages,
    editions: { docs: [{ title, publisher: ["Example House"], format: [(editions.find(([code]) => code === isbn) ?? editions[0])[1]].filter(Boolean) }] },
});
const starfall = (n, year) => ({ id: 5000 + n + (year === 2020 ? 100 : 0), series: { id: 1, name: "Starfall", volume: year === 2020 ? 2 : 1, year_began: year }, number: String(n), cover_date: `${year + Math.floor(n / 10)}-0${(n % 9) + 1}-01`, image: null, upc: `${year === 2020 ? "700000000023" : "700000000016"}${String(n).padStart(3, "0")}11` });
const ISSUES = [...Array.from({ length: 12 }, (_, i) => starfall(i + 1, 2012)), starfall(1, 2020), starfall(2, 2020)];
const issueInFull = (i) => ({
    ...i, series: { ...i.series, series_type: { name: "Ongoing Series" }, genres: [{ name: "Science Fiction" }] }, publisher: { name: "Example Comics" }, imprint: null, title: "", name: ["The Long Night"], rating: { name: "Teen" }, page: 32, store_date: i.cover_date,
    desc: "A stand-in description of one issue, long enough to wrap onto a second line on a phone.", arcs: [{ name: "The First Winter" }], characters: [{ name: "Captain Example" }, { name: "The Lamplighter" }],
    credits: [{ creator: "Wren Writer", role: [{ name: "Writer" }] }, { creator: "Ari Artist", role: [{ name: "Artist" }, { name: "Cover" }] }], resource_url: `https://metron.cloud/issue/${i.id}/`,
});

createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/igdb/")) {
        let query = "";
        for await (const chunk of req) query += chunk;
        return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(igdb(url.pathname.slice(6), query)));
    }
    const legoFile = LEGO_FILES[url.pathname.match(/^\/rebrickable\/(\w+)\.csv\.gz$/)?.[1]];
    if (legoFile) return res.writeHead(200, { "content-type": "application/gzip" }).end(gzipSync(legoFile));
    const json = (body, status = 200, headers = {}) => res.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(body));
    if (url.pathname.startsWith("/steam/ISteamUser/ResolveVanityURL")) {
        const steamid = { "stand-in": "76561190000000001", private: "76561190000000002" }[url.searchParams.get("vanityurl")];
        return json({ response: steamid ? { success: 1, steamid } : { success: 42, message: "No match" } });
    }
    if (url.pathname.startsWith("/steam/IPlayerService/GetOwnedGames")) {
        return json({ response: url.searchParams.get("steamid") === "76561190000000001" ? { game_count: STEAM_GAMES.length, games: STEAM_GAMES } : {} });
    }
    if (url.pathname === "/psn/api/authz/v3/oauth/authorize") {
        const refused = /npsso=bad/.test(req.headers.cookie ?? "");
        return json({}, 302, { location: refused ? "https://example.com/?error=login_required" : "com.scee.psxandroid.scecompcall://redirect/?code=v3.standin&cid=1" });
    }
    if (url.pathname === "/psn/api/authz/v3/oauth/token") return json({ access_token: "stand-in" });
    if (url.pathname === "/psn/api/graphql/v1/op") {
        const { start } = JSON.parse(url.searchParams.get("variables"));
        // Fewer at a time than asked for, as Sony may do.
        return json({ data: { purchasedTitlesRetrieve: { games: PSN_GAMES.slice(start, start + 4) } } });
    }
    if (url.pathname.startsWith("/bgg/")) {
        const xml = (items, status = 200) => res.writeHead(status, { "content-type": "text/xml" }).end(`<?xml version="1.0" encoding="utf-8"?><items total="${items.length}" termsofuse="stand-in">${items.join("")}</items>`);
        console.log(`bgg ${url.pathname}${url.search}`);
        if (!/^Bearer \S/.test(req.headers.authorization ?? "")) return res.writeHead(401).end("Unauthorized");
        if (url.pathname === "/bgg/thing") {
            const ids = url.searchParams.get("id").split(",");
            return ids.length > 20 ? res.writeHead(400).end() : xml(BOARD_GAMES.filter(([id]) => ids.includes(String(id))).map(bggThing));
        }
        // Somebody's own list: anyone but "nobody". The first request for it says "ask again".
        if (url.pathname === "/bgg/collection") {
            if (url.searchParams.get("username") === "nobody") return res.writeHead(200).end(`<?xml version="1.0"?><errors><error><message>Invalid username specified</message></error></errors>`);
            if ((collecting = !collecting)) return res.writeHead(202).end("<message>Your request for this collection has been accepted</message>");
            return xml(BOARD_GAMES.slice(0, 6).map(([id, name, year]) => `<item objecttype="thing" objectid="${id}" subtype="boardgame" collid="${id}1"><name sortindex="1">${escape(name)}</name><yearpublished>${year}</yearpublished><status own="1" prevowned="0" /><numplays>1</numplays></item>`));
        }
        if (url.pathname === "/bgg/plays") {
            const page = Number(url.searchParams.get("page"));
            const plays = Array.from({ length: 130 }, (_, i) => {
                const [id, name] = BOARD_GAMES[i % 5];
                const date = new Date(Date.UTC(2026, 10, 30) - i * 86400000).toISOString().slice(0, 10);
                return `<play id="${7000 + i}" date="${date}" quantity="1" length="${i % 2 ? 0 : 60}" incomplete="0" nowinstats="0" location=""><item name="${escape(name)}" objecttype="thing" objectid="${id}"/><players><player username="${url.searchParams.get("username")}" userid="1" name="Me" win="${i % 2}"/><player username="" userid="0" name="Sam" win="${1 - (i % 2)}"/><player username="" userid="0" name="Robin" win="0"/></players></play>`;
            });
            return res.writeHead(200, { "content-type": "text/xml" }).end(`<?xml version="1.0" encoding="utf-8"?><plays username="x" userid="1" total="130" page="${page}">${plays.slice((page - 1) * 100, page * 100).join("")}</plays>`);
        }
        const words = url.searchParams.get("query").toLowerCase().split(" ");
        if (words.includes("down")) return res.writeHead(503).end();
        if (words.includes("busy") && (busy = !busy)) return res.writeHead(202).end("<message>Your request has been accepted</message>");
        return xml(BOARD_GAMES.filter(([, name]) => words.every((w) => name.toLowerCase().includes(w))).map(([id, name, year]) => `<item type="boardgame" id="${id}"><name type="primary" value="${escape(name)}"/><yearpublished value="${year}"/></item>`));
    }
    if (url.pathname.startsWith("/openlibrary/")) {
        console.log(`openlibrary ${url.pathname} ${url.searchParams.get("q") ?? ""}`);
        const page = url.pathname.match(/^\/openlibrary\/works\/(OL\d+W)\.json$/)?.[1];
        if (page) return BOOKS.some(([id]) => id === page) ? json({ type: { key: "/type/work" }, description: { value: "A stand-in description of a book, long enough to wrap onto a second line on a phone.\r\n\r\n----------\r\nAlso contained in: something else" } }) : json({}, 404);
        const q = url.searchParams.get("q").toLowerCase();
        if (/\bdown\b/.test(q)) return json({}, 503);
        const [, field, value] = q.match(/^(isbn|key):(.+)$/) ?? [];
        const words = q.split(/[^\w]+/).filter(Boolean);
        const docs = BOOKS.filter(([id, title, author, , , , ...editions]) => (field === "isbn" ? editions.some(([code]) => code === value) : field === "key" ? value === `/works/${id.toLowerCase()}` : words.every((w) => `${title} ${author}`.toLowerCase().includes(w))));
        return json({ numFound: docs.length, docs: docs.map((d) => olDoc(d, value)) });
    }
    if (url.pathname.startsWith("/metron/issue/")) {
        console.log(`metron ${url.pathname}${url.search}`);
        if (!/^Bearer \S/.test(req.headers.authorization ?? "")) return json({ detail: "Authentication credentials were not provided." }, 401);
        const id = url.pathname.match(/^\/metron\/issue\/(\d+)\/$/)?.[1];
        const one = ISSUES.find((i) => String(i.id) === id);
        if (id) return one ? json(issueInFull(one)) : json({}, 404);
        const p = url.searchParams;
        if (p.get("series_q") === "down") return json({}, 503);
        const found = ISSUES.filter((i) => (!p.has("upc") || i.upc === p.get("upc")) && (!p.has("upc_starts_with") || i.upc.startsWith(p.get("upc_starts_with"))) && (!p.has("number") || i.number === p.get("number")) && (!p.has("series_q") || p.get("series_q").toLowerCase().split(" ").every((w) => i.series.name.toLowerCase().includes(w))));
        return json({ count: found.length, next: null, results: found });
    }
    if (url.pathname === "/ai/v1/models") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "stand-in-model" }] }));
    // The embedding model: a text's "meaning" is the words in it, counted into 256 places.
    if (url.pathname === "/embed/v1/models") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "stand-in-embedder" }] }));
    if (url.pathname === "/embed/v1/embeddings") {
        let body = "";
        for await (const chunk of req) body += chunk;
        const { input } = JSON.parse(body);
        console.log(`--- embeddings: ${input.length} texts`);
        const embedding = (text) => {
            const v = Array(256).fill(0.01);
            for (const word of text.toLowerCase().match(/\p{L}{4,}/gu) ?? []) v[[...word].reduce((h, c) => (h * 31 + c.codePointAt(0)) % 256, 7)]++;
            return v;
        };
        return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: input.map((text, index) => ({ index, embedding: embedding(text) })) }));
    }
    if (url.pathname === "/ai/v1/chat/completions") {
        let body = "";
        for await (const chunk of req) body += chunk;
        const { messages, response_format } = JSON.parse(body);
        const [system, user] = messages;
        if (Array.isArray(user.content)) {
            const jpeg = Buffer.from(user.content.find((p) => p.type === "image_url").image_url.url.split(",")[1], "base64");
            const kind = response_format?.json_schema?.name;
            if (kind === "shelf" || kind === "thing") {
                console.log(`--- ${kind}: ${jpeg.length} bytes`);
                await new Promise((done) => setTimeout(done, 800));
                const content = kind === "shelf" ? { items: SPINES } : { category: "Guitar", make: "Example", model: "Standard", serial: "EX 0012345", year: null };
                return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }));
            }
            if (kind === "lego") {
                await new Promise((done) => setTimeout(done, 800));
                return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(LEGO_BOXES[legoBox++ % LEGO_BOXES.length]) } }] }));
            }
            const answer = COVERS[process.env.COVER ?? cover++ % COVERS.length];
            console.log(`--- cover: ${jpeg.length} bytes, answered ${JSON.stringify(answer)}`);
            await new Promise((done) => setTimeout(done, 1500));
            if (answer === "blind") return res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "image input is not supported" } }));
            return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }));
        }
        const format = response_format?.json_schema?.name;
        const reply = (value) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(value) } }] }));
        if (/break/i.test(user.content)) return res.writeHead(500).end();
        // The library filter: a few words are understood, enough to try the screens.
        if (format === "library_filter") {
            const has = (re) => re.test(user.content);
            console.log(`--- library question: ${user.content}`);
            await new Promise((done) => setTimeout(done, 800));
            return reply({
                kinds: has(/board game/i) ? ["board_game"] : has(/film|movie/i) ? ["movie"] : has(/show/i) ? ["tv"] : [],
                genres: [], moods: ["funny", "tense", "sad", "epic"].filter((m) => has(new RegExp(m === "funny" ? "funny|lighter" : m, "i"))), attention: null,
                min_minutes: null, max_minutes: has(/short/i) ? 100 : has(/under an hour/i) ? 60 : null, players: has(/four/i) ? 4 : null,
                have: has(/own/i) ? "own" : "now", seen: "no", from_year: null, to_year: null, loved: false, name: "", like: user.content.match(/like (?:the show |the film )?(.+?)(?:,? but .*)?[.?]?$/i)?.[1] ?? "", about: user.content.match(/about (.+?)[.?]?$/i)?.[1] ?? "", together: has(/\bus\b/i), sort: has(/newest/i) ? "newest" : "fit",
            });
        }
        // What happened: "finished X", "watched X" and "won at X", joined by "and".
        if (format === "what_happened") {
            await new Promise((done) => setTimeout(done, 500));
            const events = user.content.split(/,? and (?=I |we )/i).flatMap((part) => {
                const [, verb, title] = part.match(/(finished|watched|won at|gave up on) (.+?)(?: last night| against .*|, .*|\.)?$/i) ?? [];
                if (!title) return [];
                const played = /won/i.test(verb);
                return [{
                    title, kind: played ? "board_game" : null, outcome: /finished|won/i.test(verb) ? "finished" : /gave/i.test(verb) ? "stopped" : "some",
                    season: null, episode: null, episodes: null, rating: Number(part.match(/(\d+) out of/)?.[1]) || null, date: null,
                    players: played ? ["Alex", ...(part.match(/against (.+?)\.?$/i)?.[1].split(/,| and /) ?? [])] : [], winners: played ? ["Alex"] : [], minutes: null,
                }];
            });
            return reply({ events });
        }
        // Every other one on the list, last first, and a number that is not on it.
        if (format === "picks") {
            const numbers = [...user.content.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1])).filter((n) => n % 2);
            return reply({ picks: [{ number: 999, reason: "Not on the list." }, ...numbers.reverse().map((number) => ({ number, reason: "It fits what you asked, says the stand-in." }))].slice(0, 8) });
        }
        if (format === "moods") {
            const moods = ["funny", "tense", "epic", "cozy", "sad"];
            const n = [...user.content].reduce((sum, c) => sum + c.charCodeAt(0), 0);
            return reply({ moods: [...new Set([moods[n % 5], moods[(n >> 3) % 5]])], attention: ["easy", "normal", "full"][n % 3] });
        }
        // The rules: quotes the first sentence with the question's last word in it.
        if (format === "rules_answer") {
            const [book, question] = user.content.split("=== End of the pages ===");
            const word = question.match(/([a-z]+)\W*$/i)[1].toLowerCase();
            const pages = book.split(/=== Page \d+ ===/).slice(1);
            console.log(`--- rules: ${pages.length} pages, ${book.length} characters, looking for "${word}"`);
            await new Promise((done) => setTimeout(done, 600));
            const at = pages.findIndex((p) => p.toLowerCase().includes(word));
            if (at < 0) return reply({ found: false, quotes: [], answer: "These pages say nothing about that." });
            const words = pages[at].split(/(?<=\.)\s+/).find((s) => s.toLowerCase().includes(word)).trim();
            return reply({ found: true, quotes: [{ page: at + 1, words }, { page: 1, words: "A sentence that is in no rulebook." }], answer: "Yes, says the stand-in." });
        }
        if (format === "recap") {
            console.log(`--- recap of:\n${user.content}`);
            await new Promise((done) => setTimeout(done, 600));
            return reply({ recap: `The stand-in read ${user.content.split("\n").length} descriptions. Things are moving.`, last: "The last one ended on a door closing." });
        }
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
    if (path === "search/collection") return send({ results: /matrix/i.test(url.searchParams.get("query") ?? "") ? [{ id: 2344, name: "The Matrix Collection" }] : [] });
    if (path === "collection/2344") {
        const films = Object.entries(TITLES).filter(([key, t]) => key.startsWith("movie/") && /matrix/i.test(t.title));
        return send({ id: 2344, name: "The Matrix Collection", parts: films.map(([key, t]) => ({ id: Number(key.split("/")[1]), media_type: "movie", title: t.title, release_date: t.release_date, poster_path: null })) });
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
