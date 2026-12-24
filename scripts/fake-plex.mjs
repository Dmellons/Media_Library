// scripts/fake-plex.mjs — a stand-in Plex server, for trying the sync where the
// real one cannot be reached. Start it beside scripts/fake-tmdb.mjs, then run
// the app with PLEX_SERVER_BASE_URL=http://localhost:4011 and
// PLEX_TOKEN=stand-in.
//
//   node scripts/fake-plex.mjs [how many extra films]
//
// To see how the app copes when things change, visit http://localhost:4011/become/…
//   normal · fewer (one film gone) · empty · broken (stops after the first page) · down (errors)
//   watching (both accounts watch something now)
import { createServer } from "node:http";

const extra = Number(process.argv[2] ?? 0);
const at = 1_700_000_000;
const film = (title, year, ids, addedAt = at) => ({ title, year, addedAt, guid: "plex://movie/stand-in", Guid: ids.map((id) => ({ id })) });
const SECTIONS = [
    { key: "1", type: "movie", agent: "tv.plex.agents.movie", title: "Films" },
    { key: "2", type: "show", agent: "tv.plex.agents.series", title: "Shows" },
    { key: "3", type: "movie", agent: "com.plexapp.agents.imdb", title: "4K films" },
    { key: "4", type: "movie", agent: "tv.plex.agents.none", title: "Home videos" },
    { key: "5", type: "artist", agent: "tv.plex.agents.music", title: "Music" },
];
const LIBRARY = {
    1: [
        film("The Matrix", 1999, ["imdb://tt0133093", "tmdb://603"]),
        film("Dune: Part Two", 2024, ["tmdb://693134"]),
        film("The Matrix Resurrections", 2021, ["tmdb://624860"]),
        film("A Film Nobody Can Match", 2011, []),
        ...Array.from({ length: extra }, (_, i) => film(`Extra Film ${i + 1}`, 2000, [`tmdb://${9_000_000 + i}`])),
    ],
    2: [film("Shōgun", 2024, ["tmdb://126308"]), film("Breaking Bad", 2008, ["tvdb://81189"])],
    // The old agents: one id each, in `guid`. The Matrix is here a second time, and was here first.
    3: [
        { title: "The Matrix", year: 1999, addedAt: at - 86_400, guid: "com.plexapp.agents.themoviedb://603?lang=en" },
        { title: "The Matrix Reloaded", year: 2003, addedAt: at, guid: "com.plexapp.agents.imdb://tt0234215?lang=en" },
    ],
    4: [{ title: "A Home Video", guid: "local://1" }],
};
// What was watched, as the server tells it: the owner's marks are on the library's
// own rows, and everybody else's plays are in the history.
for (const [key, items] of Object.entries(LIBRARY)) items.forEach((item, i) => (item.ratingKey = `${key}${String(i).padStart(5, "0")}`));
const now = () => Math.floor(Date.now() / 1000);
const ACCOUNTS = [{ id: 0, name: "" }, { id: 1, name: "The owner" }, { id: 7001, name: "Somebody else" }];
const episode = (show, season, number, at) => ({ type: "episode", grandparentTitle: show.title, grandparentRatingKey: show.ratingKey, parentIndex: season, index: number, at });
/** Nothing until /become/watching, so that somebody can be linked first. */
let watched = [];
const watch = () => {
    const [shogun] = LIBRARY[2];
    const [matrix, dune] = LIBRARY[1];
    watched = [
        { account: 1, type: "movie", title: matrix.title, ratingKey: matrix.ratingKey, at: now() },
        { account: 7001, type: "movie", title: dune.title, ratingKey: dune.ratingKey, at: now() },
        ...[1, 2, 3].map((n) => ({ account: 1, ...episode(shogun, 1, n, now() + n) })),
        ...[1, 2].map((n) => ({ account: 7001, ...episode(shogun, 1, n, now() + n) })),
    ];
};
let mode = "normal";

createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const send = (body, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    const become = url.pathname.match(/^\/become\/(\w+)$/);
    if (become?.[1] === "watching") {
        watch();
        return send({ watched: watched.length });
    }
    if (become) return send({ mode: (mode = become[1]) });
    if (req.headers["x-plex-token"] !== "stand-in") return send({}, 401);
    if (mode === "down") return send({}, 503);
    if (url.pathname === "/library/sections") return send({ MediaContainer: { size: SECTIONS.length, Directory: SECTIONS } });
    if (url.pathname === "/accounts") return send({ MediaContainer: { size: ACCOUNTS.length, Account: ACCOUNTS } });
    if (url.pathname === "/status/sessions/history/all") {
        const rows = watched.filter((w) => w.account === Number(url.searchParams.get("accountID"))).map(({ account, at: viewedAt, ...w }) => ({ ...w, accountID: account, viewedAt }));
        return send({ MediaContainer: { size: rows.length, totalSize: rows.length, Metadata: rows } });
    }
    if (url.searchParams.has("unwatched")) {
        const [section, type] = [url.pathname.split("/")[3], url.searchParams.get("type") === "4" ? "episode" : "movie"];
        const rows = watched.filter((w) => w.account === 1 && w.type === type && (w.grandparentRatingKey ?? w.ratingKey).startsWith(section)).map(({ at: lastViewedAt, ...w }) => ({ ...w, lastViewedAt, viewCount: 1 }));
        return send({ MediaContainer: { size: rows.length, totalSize: rows.length, Metadata: rows } });
    }
    const items = LIBRARY[url.pathname.match(/^\/library\/sections\/(\d+)\/all$/)?.[1]];
    if (!items) return send({}, 404);
    const all = mode === "empty" ? [] : mode === "fewer" ? items.filter((i) => i.title !== "The Matrix Resurrections") : items;
    const start = Number(req.headers["x-plex-container-start"] ?? 0);
    const page = mode === "broken" && start > 0 ? [] : all.slice(start, start + Number(req.headers["x-plex-container-size"] ?? all.length));
    send({ MediaContainer: { size: page.length, totalSize: all.length, offset: start, ...(page.length ? { Metadata: page } : {}) } });
}).listen(4011, () => console.log("Stand-in Plex on http://localhost:4011"));
