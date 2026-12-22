import assert from "node:assert/strict";
import { test } from "node:test";
import { ABOUT_VERSION, episodeFrom, gameAbout, isComplete, seasonsFrom, tmdbAbout, tomatometer } from "./about";

test("a film with nothing filled in stores nothing", () => {
    assert.deepEqual(tmdbAbout("movie", { title: "X", original_title: "X", tagline: "", budget: 0, revenue: 0, vote_average: 0, vote_count: 0, homepage: "", imdb_id: null, belongs_to_collection: null }, ["US"]), { version: ABOUT_VERSION });
});

test("a film's rating comes from its cinema release, in the regions asked for", () => {
    const release_dates = {
        results: [
            { iso_3166_1: "US", release_dates: [{ type: 5, certification: "NR" }, { type: 3, certification: "PG-13" }] },
            { iso_3166_1: "GB", release_dates: [{ type: 3, certification: "12A" }] },
            { iso_3166_1: "CA", release_dates: [{ type: 3, certification: "" }] },
        ],
    };
    assert.deepEqual(tmdbAbout("movie", { release_dates }, ["US", "CA"]).ageRatings, { US: "PG-13" });
});

test("film crew is grouped by job, each person once", () => {
    const crew = [{ name: "A", job: "Director" }, { name: "B", job: "Screenplay" }, { name: "B", job: "Story" }, { name: "C", job: "Caterer" }];
    assert.deepEqual(tmdbAbout("movie", { credits: { crew } }, []).crew, [{ job: "Director", names: ["A"] }, { job: "Writer", names: ["B"] }]);
});

test("a show's cast is in billing order with roles and episode counts", () => {
    const cast = [
        { name: "Second", order: 1, roles: [{ character: "" }], total_episode_count: 3 },
        { name: "First", order: 0, profile_path: "/a.jpg", roles: [{ character: "Hero" }, { character: "Twin" }, { character: "Hero" }], total_episode_count: 10 },
    ];
    assert.deepEqual(tmdbAbout("tv", { aggregate_credits: { cast } }, []).cast, [
        { name: "First", role: "Hero, Twin", photoUrl: "https://image.tmdb.org/t/p/w185/a.jpg", episodes: 10 },
        { name: "Second", episodes: 3 },
    ]);
});

test("official trailers come first, then the rest, then teasers; other sites and odd ids are left out", () => {
    const results = [
        { site: "Vimeo", type: "Trailer", official: true, key: "vimeo123" },
        { site: "YouTube", type: "Teaser", official: true, key: "teaser1", name: "Tease" },
        { site: "YouTube", type: "Trailer", official: false, key: "fan1234" },
        { site: "YouTube", type: "Trailer", official: true, key: "real-12_", name: "Main" },
        { site: "YouTube", type: "Trailer", official: true, key: "x?a=1&b" },
        { site: "YouTube", type: "Featurette", official: true, key: "feature1" },
    ];
    assert.deepEqual(tmdbAbout("movie", { videos: { results } }, []).trailers, [
        { name: "Main", key: "real-12_" },
        { name: "Trailer", key: "fan1234" },
        { name: "Tease", key: "teaser1" },
    ]);
});

test("only web addresses become links", () => {
    assert.equal(tmdbAbout("tv", { homepage: "javascript:alert(1)" }, []).links, undefined);
    assert.equal(gameAbout({ websites: [{ url: "javascript:alert(1)", type: { type: "Steam" } }] }).links, undefined);
});

test("specials come after the numbered seasons", () => {
    const seasons = seasonsFrom([{ season_number: 0, episode_count: 2 }, { season_number: 2, episode_count: 8 }, { season_number: 1, episode_count: 10, name: "Season One" }]);
    assert.deepEqual(seasons.map((s) => s.name), ["Season One", "Season 2", "Specials"]);
});

test("an episode keeps its people and drops blanks", () => {
    const e = episodeFrom({
        episode_number: 3, name: "", overview: "", air_date: "", runtime: null, episode_type: "standard", vote_average: 0, vote_count: 0,
        crew: [{ name: "D", job: "Director" }, { name: "W", job: "Teleplay" }],
        guest_stars: [{ name: "G", character: "Guest" }],
    });
    assert.deepEqual(e, { number: 3, name: "Episode 3", directors: ["D"], writers: ["W"], guests: [{ name: "G", role: "Guest" }] });
});

test("a game's companies are split by what they did, and platforms show their first release", () => {
    const about = gameAbout(
        {
            total_rating: 87.44, total_rating_count: 12,
            involved_companies: [{ developer: true, publisher: true, company: { name: "A" } }, { publisher: true, company: { name: "B" } }, { company: { name: "Porter" } }],
            release_dates: [{ date: 1628812800, platform: { name: "Xbox" } }, { date: 1600300800, platform: { name: "PC" } }, { date: 1500000000, platform: { name: "Xbox" } }, { platform: { name: "Switch" } }],
        },
        { normally: 90000 },
    );
    assert.deepEqual(about, {
        version: ABOUT_VERSION,
        score: { value: 8.7, votes: 12 },
        developers: ["A"],
        publishers: ["A", "B"],
        releases: [{ platform: "Xbox", date: "2017-07-14" }, { platform: "PC", date: "2020-09-17" }],
        timeToBeat: { hastily: undefined, normally: 25, completely: undefined },
    });
});

test("stills leave out artwork with words on it", () => {
    const backdrops = [{ file_path: "/a.jpg", iso_639_1: "en" }, { file_path: "/b.jpg", iso_639_1: null }];
    assert.deepEqual(tmdbAbout("tv", { images: { backdrops } }, []).screenshots, ["https://image.tmdb.org/t/p/w780/b.jpg"]);
});

test("the Rotten Tomatoes score is read from OMDb's list of ratings", () => {
    assert.equal(tomatometer({ Ratings: [{ Source: "Internet Movie Database", Value: "8.7/10" }, { Source: "Rotten Tomatoes", Value: "83%" }] }), 83);
    assert.equal(tomatometer({ Ratings: [{ Source: "Rotten Tomatoes", Value: "0%" }] }), 0);
    assert.equal(tomatometer({ Ratings: [{ Source: "Rotten Tomatoes", Value: "N/A" }] }), null);
    assert.equal(tomatometer({}), null);
});

test("older rows, and rows never scored once a key is set, are read again", () => {
    assert.equal(isComplete(null, true, false), false);
    assert.equal(isComplete({ tagline: "old" }, true, false), false);
    assert.equal(isComplete({ version: ABOUT_VERSION }, true, false), true);
    assert.equal(isComplete({ version: ABOUT_VERSION }, true, true), false);
    assert.equal(isComplete({ version: ABOUT_VERSION, rottenTomatoes: null }, true, true), true);
    assert.equal(isComplete({ version: ABOUT_VERSION }, false, true), true);
});
