import assert from "node:assert/strict";
import { test } from "node:test";
import { bookFrom, descriptionFrom, formatFrom, genresFrom, isComic } from "./openlibrary-parse";

test("a work is read with the format of the edition that matched", () => {
    const book = bookFrom({
        key: "/works/OL100W", title: " The Glass Orchard ", author_name: ["Nora Example", "Nora Example"], first_publish_year: 1998, cover_i: 42, number_of_pages_median: 412,
        subject: ["Fiction, fantasy, general", "Orchards"], editions: { docs: [{ format: ["Mass Market Paperback"] }] },
    })!;
    assert.deepEqual([book.kind, book.sourceId, book.name, book.year, book.format], ["book", "OL100W", "The Glass Orchard", 1998, "paperback"]);
    assert.equal(book.posterUrl, "https://covers.openlibrary.org/b/id/42-M.jpg");
    assert.deepEqual(book.details, { authors: ["Nora Example"], pages: 412 });
    assert.deepEqual(book.genres, ["Fantasy"]);
});

test("a work with almost nothing filled in still reads, and one with no title or id does not", () => {
    const bare = bookFrom({ key: "/works/OL1W", title: "Untold" })!;
    assert.deepEqual([bare.year, bare.posterUrl, bare.genres, bare.details, bare.format], [null, null, [], {}, null]);
    assert.equal(bookFrom({ key: "/works/OL1W" }), null);
    assert.equal(bookFrom({ key: "/authors/OL1A", title: "Someone" }), null);
});

test("a graphic novel is a comic; a novel with one adaptation among its subjects is not", () => {
    assert.equal(isComic(["Comic books, strips", "Science fiction"]), true);
    assert.equal(isComic(["Comics & graphic novels, manga, general"]), true);
    assert.equal(isComic([...Array.from({ length: 20 }, (_, i) => `Subject ${i}`), "Graphic novels"]), false);
    assert.equal(isComic([]), false);
    assert.equal(formatFrom(["Paperback"], true), "graphic_novel");
});

test("editions name their format in many ways", () => {
    assert.equal(formatFrom(["Library Binding"]), "hardcover");
    assert.equal(formatFrom(["Trade paperback"]), "paperback");
    assert.equal(formatFrom(["Audio CD"]), "audiobook");
    assert.equal(formatFrom(["Unknown Binding"]), null);
});

test("genres come from free text, the most mentioned first", () => {
    assert.deepEqual(genresFrom(["Fiction, science fiction, general", "Science-fiction", "Adventure stories", "nyt:trade=2011"]), ["Science Fiction", "Adventure"]);
});

test("a description loses the notes readers leave under it", () => {
    assert.equal(descriptionFrom({ description: { value: "**First** line.\r\n\r\nSee [this book](https://example.com).\r\n\r\n----------\r\nAlso contained in: X" } }), "First line.\n\nSee this book.");
    assert.equal(descriptionFrom({ description: "Plain. ([source][1])\n\n  [1]: https://example.com" }), "Plain.");
    assert.equal(descriptionFrom({}), null);
});
