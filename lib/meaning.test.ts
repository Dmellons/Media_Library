import assert from "node:assert/strict";
import { test } from "node:test";
import { closenessTo, fromBytes, likeness, searchText, titleText, toBytes, unitVector } from "./meaning";

const title = { name: "The Lamp", overview: "  A keeper\n finds a door. " };

test("each family of models gets the wording it was trained with", () => {
    assert.equal(titleText("some-model", title), "The Lamp. A keeper finds a door.");
    assert.equal(titleText("ggml-org/embeddinggemma-300M-GGUF", title), "title: The Lamp | text: A keeper finds a door.");
    assert.equal(searchText("ggml-org/embeddinggemma-300M-GGUF", "a lighthouse "), "task: search result | query: a lighthouse");
    assert.match(searchText("nomic-embed-text-v1.5", "x"), /^search_query: x$/);
    assert.equal(searchText("some-model", "x"), "x");
    assert.ok(titleText("m", { ...title, overview: "word ".repeat(5000) }).length < 1300);
});

test("only a list of numbers with some length is a vector", () => {
    assert.deepEqual([...unitVector([3, 4])!].map((n) => n.toFixed(1)), ["0.6", "0.8"]);
    for (const bad of [null, "AAAA", [], [0, 0], [1, NaN], [1, "2"], [[1, 2]]]) assert.equal(unitVector(bad), null);
});

test("a vector survives the database, wherever its bytes start", () => {
    const v = unitVector([1, -2, 3])!;
    const shifted = Buffer.concat([Buffer.from([0]), toBytes(v)]).subarray(1);
    assert.deepEqual(fromBytes(shifted), v);
});

test("closeness is the average over what was looked for, and never across models", () => {
    const [x, y, both] = [unitVector([1, 0])!, unitVector([0, 1])!, unitVector([1, 1])!];
    assert.equal(likeness(x, unitVector([1, 0, 0])!), null);
    const got = closenessTo([x, y], new Map([["x", x], ["both", both], ["other model", unitVector([1, 0, 0])!]]));
    assert.deepEqual([...got.keys()], ["x", "both"]);
    assert.ok(got.get("both")! > got.get("x")!);
});
