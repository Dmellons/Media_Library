import assert from "node:assert/strict";
import { test } from "node:test";
import { pagesFor, readPages, readRulesAnswer, type BookPage } from "./rules";

const page = (n: number, text: string, book = "Rules"): BookPage => ({ rulebookId: book, book, page: n, text });

test("a book needs some text, and not too much", () => {
    assert.equal(readPages(["", " ", "3"]), null);
    assert.equal(readPages("no pages"), null);
    assert.equal(readPages(["x".repeat(700_000)]), null);
    assert.deepEqual(readPages(["", `a  b\u0000 ${"word ".repeat(100)}`])?.[0], "");
});

test("a short book is read whole, and a long one where it matters, in order", () => {
    const pages = [page(1, "Setup. Shuffle the cards."), page(2, "Cards are drawn. Trading cards is allowed on your turn."), page(3, "Cards score at the end."), page(4, "Trades with the bank cost three cards.")];
    assert.equal(pagesFor("Can I trade?", pages).length, 4);
    assert.deepEqual(pagesFor("Can I trade cards with others?", pages, 100).map((p) => p.page), [2, 4]);
    assert.equal(pagesFor("anything", [page(1, "")]).length, 0);
});

test("a quote counts only when it is on a page, and says which", () => {
    const pages = [page(4, "You may play one card per turn."), page(4, "Storms: play two cards\nper turn.", "Expansion")];
    const read = readRulesAnswer({ found: true, answer: " Yes. ", quotes: [{ page: 1, words: "Play two cards per turn" }, { page: 2, words: "You always win the game." }, { page: 9, words: "one card per turn" }] }, pages)!;
    assert.deepEqual(read, { found: true, answer: "Yes.", quotes: [{ book: "Expansion", page: 4, words: "Play two cards per turn" }, { book: "Rules", page: 4, words: "one card per turn" }] });
    assert.deepEqual(readRulesAnswer({ found: false, answer: "It does not say.", quotes: [{ page: 1, words: "one card per turn" }] }, pages)?.quotes, []);
    assert.equal(readRulesAnswer({ found: true }, pages), null);
    assert.equal(readRulesAnswer(null, pages), null);
});
