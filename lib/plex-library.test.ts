import assert from "node:assert/strict";
import { test } from "node:test";
import { plexIds, plexItemFrom, sectionKind, uniqueTitles } from "./plex-library";

test("ids are read from a current library", () => {
    const raw = { guid: "plex://movie/5d776825880197001ec967c6", Guid: [{ id: "imdb://tt0133093" }, { id: "tmdb://603" }, { id: "tvdb://169" }] };
    assert.deepEqual(plexIds(raw), { tmdb: "603", imdb: "tt0133093", tvdb: "169" });
});

test("ids are read from a library on the old agents", () => {
    assert.deepEqual(plexIds({ guid: "com.plexapp.agents.themoviedb://603?lang=en" }), { tmdb: "603" });
    assert.deepEqual(plexIds({ guid: "com.plexapp.agents.imdb://tt0133093?lang=en" }), { imdb: "tt0133093" });
    assert.deepEqual(plexIds({ guid: "com.plexapp.agents.thetvdb://81189?lang=en" }), { tvdb: "81189" });
});

test("anything else has no ids", () => {
    assert.deepEqual(plexIds({ guid: "local://1234" }), {});
    assert.deepEqual(plexIds({ guid: "tmdb://603abc" }), {});
    assert.deepEqual(plexIds({}), {});
});

test("an item keeps its name, year and arrival date", () => {
    assert.deepEqual(plexItemFrom("movie", { ratingKey: "12", title: " The Matrix ", year: 1999, addedAt: 1408525217, Guid: [{ id: "tmdb://603" }] }), {
        key: "12",
        kind: "movie",
        name: "The Matrix",
        year: 1999,
        addedAt: new Date("2014-08-20T09:00:17Z"),
        ids: { tmdb: "603" },
    });
});

test("only film and show libraries count, and not home videos", () => {
    assert.equal(sectionKind({ type: "movie", agent: "tv.plex.agents.movie" }), "movie");
    assert.equal(sectionKind({ type: "show", agent: "tv.plex.agents.series" }), "tv");
    assert.equal(sectionKind({ type: "artist", agent: "tv.plex.agents.music" }), null);
    assert.equal(sectionKind({ type: "movie", agent: "com.plexapp.agents.none" }), null);
    assert.equal(sectionKind({ type: "movie", agent: "tv.plex.agents.none" }), null);
});

test("a title in two libraries is one title, from its first arrival", () => {
    const at = (iso: string | null) => ({ kind: "movie" as const, sourceId: "603", name: "The Matrix", year: 1999, addedAt: iso ? new Date(iso) : null });
    assert.deepEqual(uniqueTitles([at(null), at("2024-05-01"), at("2020-05-01")]), [at("2020-05-01")]);
    // TMDB reuses numbers between films and shows.
    assert.equal(uniqueTitles([at(null), { ...at(null), kind: "tv" }]).length, 2);
});
