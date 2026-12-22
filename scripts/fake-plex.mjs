// scripts/fake-plex.mjs — a stand-in Plex server, for trying the sync where the
// real one cannot be reached. Start it beside scripts/fake-tmdb.mjs, then run
// the app with PLEX_SERVER_BASE_URL=http://localhost:4011 and
// PLEX_TOKEN=stand-in.
//
//   node scripts/fake-plex.mjs [how many extra films]
//
// To see how the app copes when things change, visit http://localhost:4011/become/…
//   normal · fewer (one film gone) · empty · broken (stops after the first page) · down (errors)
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
let mode = "normal";

createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const send = (body, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    const become = url.pathname.match(/^\/become\/(\w+)$/);
    if (become) return send({ mode: (mode = become[1]) });
    if (req.headers["x-plex-token"] !== "stand-in") return send({}, 401);
    if (mode === "down") return send({}, 503);
    if (url.pathname === "/library/sections") return send({ MediaContainer: { size: SECTIONS.length, Directory: SECTIONS } });
    const items = LIBRARY[url.pathname.match(/^\/library\/sections\/(\d+)\/all$/)?.[1]];
    if (!items) return send({}, 404);
    const all = mode === "empty" ? [] : mode === "fewer" ? items.filter((i) => i.title !== "The Matrix Resurrections") : items;
    const start = Number(req.headers["x-plex-container-start"] ?? 0);
    const page = mode === "broken" && start > 0 ? [] : all.slice(start, start + Number(req.headers["x-plex-container-size"] ?? all.length));
    send({ MediaContainer: { size: page.length, totalSize: all.length, offset: start, ...(page.length ? { Metadata: page } : {}) } });
}).listen(4011, () => console.log("Stand-in Plex on http://localhost:4011"));
