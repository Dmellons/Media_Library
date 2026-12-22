// scripts/fake-tmdb.mjs — a stand-in for TMDB and for UPCitemdb's barcode
// lookup, for trying search, title pages and scanning where the real ones
// cannot be reached. Start it, then run the app with
// TMDB_BASE_URL=http://localhost:4010/3, any TMDB_READ_ACCESS_TOKEN, and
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
const providersOf = (t) => ({
    results: { US: { flatrate: (t.flatrate ?? []).map((id) => PROVIDERS.find((p) => p.provider_id === id)), rent: (t.rent ?? []).map((id) => PROVIDERS.find((p) => p.provider_id === id)) } },
});

const PRODUCTS = {
    "0883929543236": { title: "The Matrix (4K Ultra HD + Blu-ray + Digital)", category: "Media > DVDs & Videos" },
    "0012569828708": { title: "The Matrix Reloaded [Blu-ray]", category: "Media > DVDs & Videos" },
    "0630509627475": { title: "Wingspan Board Game", category: "Toys & Games > Games > Board Games" },
};

createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/prod/trial/lookup") {
        const code = (url.searchParams.get("upc") ?? "").padStart(13, "0");
        const product = PRODUCTS[code];
        res.writeHead(product ? 200 : 404, { "content-type": "application/json" });
        return res.end(JSON.stringify(product ? { code: "OK", total: 1, items: [{ ean: code, ...product }] } : { code: "INVALID_UPC" }));
    }
    const path = url.pathname.replace(/^\/3\//, "");
    const send = (body, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

    if (path === "search/multi") {
        const q = (url.searchParams.get("query") ?? "").toLowerCase();
        return send({
            results: Object.entries(TITLES)
                .filter(([, t]) => (t.title ?? t.name).toLowerCase().includes(q))
                .map(([key, t]) => ({ id: Number(key.split("/")[1]), media_type: key.split("/")[0], title: t.title, name: t.name, release_date: t.release_date, first_air_date: t.first_air_date, poster_path: null, overview: "A stand-in overview." })),
        });
    }
    if (/^watch\/providers\/(movie|tv)$/.test(path)) return send({ results: PROVIDERS });
    const watch = path.match(/^((?:movie|tv)\/\d+)\/watch\/providers$/);
    if (watch && TITLES[watch[1]]) return send(providersOf(TITLES[watch[1]]));
    if (TITLES[path]) {
        const t = TITLES[path];
        return send({ ...t, overview: "A stand-in overview.", genres: [{ name: "Science Fiction" }], poster_path: null, backdrop_path: null, "watch/providers": providersOf(t) });
    }
    send({ status_message: "Not found" }, 404);
}).listen(4010, () => console.log("Stand-in TMDB on http://localhost:4010/3"));
