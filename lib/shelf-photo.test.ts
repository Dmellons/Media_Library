import assert from "node:assert/strict";
import { test } from "node:test";
import { boxSeries, isBoxName } from "./barcode";
import { readShelf } from "./shelf-photo";
import { readThing } from "./thing-label";

test("each spine is read once, and ones with no title are left out", () => {
    const spine = { title: "The Matrix", type: "movie", format: "DVD", platform: "", author: "", number: "" };
    assert.deepEqual(readShelf(JSON.stringify({ items: [spine, { ...spine, title: "the matrix" }, { title: "" }, null, { title: "Dune", type: "book", author: 4 }] })), [
        spine,
        { title: "Dune", type: "book", format: "", platform: "", author: "", number: "" },
    ]);
    assert.equal(readShelf("I see a shelf."), null);
});

test("a box set is told from one film", () => {
    for (const yes of ["The Matrix 4-Film Collection (Blu-ray)", "Back to the Future Trilogy", "Alien Anthology", "Harry Potter: Complete 8-Film Collection"]) assert.ok(isBoxName(yes), yes);
    for (const no of ["The Matrix (Blu-ray)", "Seven Samurai (The Criterion Collection)", "The Bone Collector"]) assert.ok(!isBoxName(no), no);
});

test("the series is what is left of a box's name", () => {
    assert.equal(boxSeries("The Matrix 4-Film Collection"), "Matrix");
    assert.equal(boxSeries("Harry Potter: Complete 8-Film Collection"), "Harry Potter");
    assert.equal(boxSeries("Back to the Future Trilogy"), "Back to the Future");
    assert.equal(boxSeries("Collection"), "Collection");
});

test("a label is read as it is, and an impossible year is not", () => {
    assert.deepEqual(readThing('{"category":"Guitar","make":"Example","model":"","serial":" 00 123-X ","year":3020}', 2026), { category: "Guitar", make: "Example", model: "", serial: "00 123-X", year: null });
    assert.equal(readThing('{"category":"Guitar","make":"","model":"","serial":"","year":null}', 2026), null);
});
