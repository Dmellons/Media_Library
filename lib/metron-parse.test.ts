import assert from "node:assert/strict";
import { test } from "node:test";
import { issueFrom, issueInFull, rankIssues, readIssueQuery, type Issue } from "./metron-parse";

const RAW = { id: 7, number: "12", cover_date: "2013-08-01", image: "https://static.example.com/a.jpg", series: { name: "Starfall", year_began: 2012 } };

test("a single issue is named by its series and number", () => {
    assert.deepEqual(issueFrom(RAW), { sourceId: "7", name: "Starfall #12", year: 2013, posterUrl: "https://static.example.com/a.jpg", seriesName: "Starfall", seriesYear: 2012 });
    assert.equal(issueFrom({ id: 1 }), null);
});

test("an issue in full", () => {
    const issue = issueInFull({
        ...RAW, store_date: "2013-06-12", publisher: { name: "Example Comics" }, imprint: null, page: 32, desc: "", rating: { name: "Unknown" }, name: ["The Long Night"], characters: [{ name: "Captain Example" }],
        credits: [{ creator: "Ari Artist", role: [{ name: "Penciller" }, { name: "Cover" }] }, { creator: "Wren Writer", role: [{ name: "Writer" }] }, { creator: "Ed Editor", role: [{ name: "Editor" }] }],
    })!;
    assert.equal(issue.releaseDate, "2013-06-12");
    assert.equal(issue.overview, null);
    assert.deepEqual(issue.details, { authors: ["Wren Writer"], pages: 32 });
    assert.deepEqual(issue.about.crew, [{ job: "Writer", names: ["Wren Writer"] }, { job: "Artist", names: ["Ari Artist"] }, { job: "Cover", names: ["Ari Artist"] }]);
    assert.equal(issue.about.ageRatings, undefined);
    assert.deepEqual(issue.about.series, ["Starfall (2012)"]);
});

test("a collection is named by its title or volume", () => {
    const tpb = { name: "Starfall", series_type: { name: "Trade Paperback" } };
    assert.equal(issueInFull({ ...RAW, number: "1", series: tpb, title: "First Light" })!.name, "Starfall: First Light");
    assert.equal(issueInFull({ ...RAW, number: "2", series: tpb })!.name, "Starfall: Vol. 2");
});

test("what a person types is read as a series and a number", () => {
    const read = (text: string) => { const q = readIssueQuery(text); return [q.series, q.number, q.year, q.certain]; };
    assert.deepEqual(read("Saga #12"), ["Saga", "12", null, true]);
    assert.deepEqual(read("Batman (2016) #050"), ["Batman", "50", 2016, true]);
    assert.deepEqual(read("Saga 12"), ["Saga", "12", null, false]);
    assert.deepEqual(read("Amazing Spider-Man issue 300"), ["Amazing Spider-Man", "300", null, true]);
    assert.deepEqual(read("Spider-Man 2099"), ["Spider-Man 2099", null, null, false]);
    assert.deepEqual(read("Saga"), ["Saga", null, null, false]);
    assert.deepEqual(read("300"), ["300", null, null, false]);
});

test("the series meant comes first, then the year meant, then the newest", () => {
    const issue = (seriesName: string, seriesYear: number): Issue => ({ sourceId: `${seriesName}${seriesYear}`, name: `${seriesName} #1`, year: seriesYear, posterUrl: null, seriesName, seriesYear });
    const all = [issue("Absolute Batman", 2024), issue("Batman", 1940), issue("Batman", 2016), issue("Batman Beyond", 1999), issue("Batman", 2011)];
    assert.deepEqual(rankIssues(readIssueQuery("batman"), all).map((i) => i.sourceId), ["Batman2016", "Batman2011", "Batman1940", "Batman Beyond1999", "Absolute Batman2024"]);
    assert.equal(rankIssues(readIssueQuery("Batman (1940) #1"), all)[0].sourceId, "Batman1940");
});
