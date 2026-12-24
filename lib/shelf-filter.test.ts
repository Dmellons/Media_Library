import assert from "node:assert/strict";
import { test } from "node:test";
import { filterOptions, isFiltering, matches, readFilter, writeFilter, type Filterable } from "./shelf-filter";

const rows: Filterable[] = [
    { name: "Shōgun", formats: ["Blu-ray"], genres: ["Drama"], status: "finished" },
    { name: "Alien", formats: ["4K Blu-ray", "Blu-ray"], genres: ["Horror", "Science Fiction"], status: null },
    { name: "Dune", authors: ["Frank Herbert"], formats: ["Paperback"], genres: ["Science Fiction"], status: "queued" },
];
const names = (query: string) => rows.filter((r) => matches(r, readFilter(Object.fromEntries([...new URLSearchParams(query).keys()].map((k) => [k, new URLSearchParams(query).getAll(k)]))))).map((r) => r.name);

test("a name is found without its accents, and a book by its author", () => {
    assert.deepEqual(names("q=shogun"), ["Shōgun"]);
    assert.deepEqual(names("q=herb"), ["Dune"]);
});

test("any choice within a list will do, and every list has to match", () => {
    assert.deepEqual(names("format=Blu-ray&format=Paperback"), ["Shōgun", "Alien", "Dune"]);
    assert.deepEqual(names("format=Blu-ray&genre=Science+Fiction"), ["Alien"]);
    assert.deepEqual(names("status=none"), ["Alien"]);
});

test("each choice is counted beside the other lists' choices, and one made can be taken back", () => {
    const options = filterOptions(rows, readFilter({ genre: "Science Fiction", format: "DVD" }));
    assert.deepEqual(options.format.find((o) => o.value === "DVD")?.count, 0);
    assert.deepEqual(options.format.find((o) => o.value === "Paperback")?.count, 1);
    assert.deepEqual(options.genre.map((o) => o.count), [0, 0, 0]);
    assert.equal(options.genre[0].value, "Science Fiction");
});

test("the address carries the choices and nothing else changes in it", () => {
    const params = writeFilter(new URLSearchParams("show=discs&q=old&format=DVD"), { q: "", format: [], genre: ["Drama", "Horror"], status: [] });
    assert.equal(params.toString(), "show=discs&genre=Drama&genre=Horror");
    assert.equal(isFiltering(readFilter({ show: "discs" })), false);
});
