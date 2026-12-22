import assert from "node:assert/strict";
import { test } from "node:test";
import { findWords } from "./find";

test("accents, case and punctuation do not matter", () => {
    assert.deepEqual(findWords("Shōgun"), ["shogun"]);
    assert.deepEqual(findWords("  Spider-Man: No Way  "), ["spider", "man", "no", "way"]);
    assert.deepEqual(findWords("Ocean’s Eleven"), ["oceans", "eleven"]);
    assert.deepEqual(findWords("Ocean's"), ["oceans"]);
});

test("letters outside the Latin alphabet are kept", () => {
    assert.deepEqual(findWords("千と千尋"), ["千と千尋"]);
});

test("a query of only punctuation or wildcards has no words", () => {
    assert.deepEqual(findWords("%_ \\ --"), []);
});
