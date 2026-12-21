import assert from "node:assert/strict";
import { test } from "node:test";
import { posterSrcSet } from "./artwork";

test("TMDB posters offer each width, whatever size was stored", () => {
  const set = posterSrcSet("https://image.tmdb.org/t/p/w500/abc.jpg");
  assert.match(set!, /\/w92\/abc\.jpg 92w, .*\/w500\/abc\.jpg 500w$/);
  assert.equal(posterSrcSet("https://image.tmdb.org/t/p/w342/abc.jpg"), set);
});

test("IGDB covers offer each width", () => {
  assert.equal(
    posterSrcSet("https://images.igdb.com/igdb/image/upload/t_cover_big/co1rd2.jpg"),
    "https://images.igdb.com/igdb/image/upload/t_cover_small/co1rd2.jpg 90w, https://images.igdb.com/igdb/image/upload/t_cover_big/co1rd2.jpg 264w, https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1rd2.jpg 528w",
  );
});

test("other hosts are left alone", () => {
  assert.equal(posterSrcSet("https://example.com/a.jpg"), undefined);
});
