import assert from "node:assert/strict";
import { test } from "node:test";
import { contrast } from "./palette";
import { spineOf } from "./spine";
import { FORMAT_LABELS } from "./labels";

test("every format has a spine that fits a shelf and can be read", () => {
    for (const format of Object.keys(FORMAT_LABELS)) {
        const s = spineOf({ name: "Dune", kind: "movie", format, cover: "#808080" });
        assert.ok(s.width >= 20 && s.width <= 60 && s.height >= 120 && s.height <= 160, format);
        assert.ok(contrast(s.ink, s.color) >= 4.5, format);
    }
});

test("a disc wears its console's colours, a book its cover's", () => {
    const disc = { name: "Hades", kind: "video_game" as const, format: "game_disc", cover: "#112233" };
    assert.notEqual(spineOf({ ...disc, platform: "PS5" }).color, spineOf({ ...disc, platform: "Xbox One" }).color);
    assert.equal(spineOf({ name: "Dune", kind: "book", format: "paperback", cover: "#b9531c" }).color, "#b9531c");
});

test("a longer book is thicker, and the same book always looks the same", () => {
    const book = { name: "Dune", kind: "book" as const, format: "paperback", cover: "#b9531c" };
    assert.ok(spineOf({ ...book, pages: 600 }).width > spineOf({ ...book, pages: 200 }).width);
    assert.deepEqual(spineOf(book), spineOf(book));
});
