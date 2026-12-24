import assert from "node:assert/strict";
import { test } from "node:test";
import { nearestHits, NoSuchPlayerError, parseCollection, parsePlays, parseSearch, parseThings, plainText, rankGames } from "./bgg-parse";

const poll = (rows: [string, number, number, number][]) =>
    `<poll name="suggested_numplayers" title="" totalvotes="50">${rows.map(([n, best, good, bad]) => `<results numplayers="${n}"><result value="Best" numvotes="${best}"/><result value="Recommended" numvotes="${good}"/><result value="Not Recommended" numvotes="${bad}"/></results>`).join("")}</poll>`;

const GAME = `<?xml version="1.0" encoding="utf-8"?><items termsofuse="x"><item type="boardgame" id="10">
<thumbnail>https://cf.geekdo-images.com/a/fit-in/200x150/filters:strip_icc()/pic1.jpg</thumbnail><image>https://cf.geekdo-images.com/a/0x0/pic1.jpg</image>
<name type="primary" sortindex="1" value="Stone &amp; Sea: The Captain&#039;s Table"/><name type="alternate" sortindex="1" value="Stein und Meer"/>
<description>First line.&amp;#10;&amp;#10;Second &amp;mdash; it&amp;rsquo;s good &amp;amp; short.</description>
<yearpublished value="2019"/><minplayers value="1"/><maxplayers value="4"/>
${poll([["1", 2, 20, 10], ["2", 10, 30, 5], ["3", 30, 10, 0], ["4", 25, 20, 1], ["4+", 0, 0, 30]])}
<playingtime value="90"/><minplaytime value="45"/><maxplaytime value="90"/><minage value="10"/>
<link type="boardgamecategory" id="1" value="Nautical"/><link type="boardgamemechanic" id="2" value="Set Collection"/>
<link type="boardgameexpansion" id="11" value="Stone &amp; Sea: Storms"/>
<link type="boardgamedesigner" id="3" value="Dana Designer"/><link type="boardgameartist" id="4" value="(Uncredited)"/><link type="boardgamepublisher" id="5" value="Example Games"/>
<statistics page="1"><ratings><usersrated value="1200"/><average value="7.84"/><ranks><rank type="subtype" id="1" name="boardgame" value="321"/><rank type="family" id="2" name="strategygames" value="90"/></ranks><averageweight value="2.4567"/></ratings></statistics>
</item></items>`;

test("a game is read in full", () => {
    const [g] = parseThings(GAME);
    assert.equal(g.name, "Stone & Sea: The Captain's Table");
    assert.equal(g.overview, "First line.\n\nSecond — it’s good & short.");
    assert.equal(g.year, 2019);
    assert.equal(g.runtimeMinutes, 90);
    assert.match(g.posterUrl!, /200x150/);
    assert.deepEqual(g.genres, ["Nautical"]);
    assert.deepEqual(g.details, { minPlayers: 1, maxPlayers: 4, bestWith: [3, 4], goodWith: [1, 2, 3, 4], minMinutes: 45, minAge: 10, complexity: 2.5, imageUrl: "https://cf.geekdo-images.com/a/0x0/pic1.jpg" });
    assert.deepEqual(g.about.score, { value: 7.8, votes: 1200 });
    assert.equal(g.about.rank, 321);
    assert.deepEqual(g.about.designers, ["Dana Designer"]);
    assert.equal(g.about.artists, undefined);
    assert.deepEqual(g.about.expansions, ["Stone & Sea: Storms"]);
});

test("an expansion says what it expands, and zeros and gaps are left out", () => {
    const [g] = parseThings(`<items><item type="boardgameexpansion" id="11"><name type="primary" value="Storms"/><yearpublished value="0"/><minplayers value="0"/><maxplayers value="0"/><playingtime value="0"/><minplaytime value="0"/><maxplaytime value="0"/><minage value="0"/>
        <link type="boardgameexpansion" id="10" value="Stone &amp; Sea" inbound="true"/><statistics><ratings><usersrated value="0"/><average value="0"/><ranks><rank name="boardgame" value="Not Ranked"/></ranks><averageweight value="0"/></ratings></statistics></item></items>`);
    assert.deepEqual(g.details, { isExpansion: true });
    assert.deepEqual(g.about.expands, ["Stone & Sea"]);
    assert.deepEqual([g.year, g.runtimeMinutes, g.posterUrl, g.overview], [null, null, null, null]);
    assert.equal(g.about.rank, undefined);
    assert.equal(g.about.score, undefined);
});

test("no results is an empty list, and anything else is an error", () => {
    assert.deepEqual(parseSearch(`<?xml version="1.0"?><items total="0" termsofuse="x"></items>`), []);
    assert.throws(() => parseSearch("<message>Your request has been accepted</message>"));
    assert.throws(() => parseThings("<html><body>Busy</body></html>"));
});

test("the nearest names are read, and the best known game comes first", () => {
    const item = (id: number, name: string, type = "primary") => `<item type="boardgame" id="${id}"><name type="${type}" value="${name}"/><yearpublished value="2000"/></item>`;
    const hits = parseSearch(`<items total="5">${item(1, "The Settlers of Catan Junior Travel")}${item(2, "Catan")}${item(3, "Catan: Seafarers")}${item(4, "Catan", "alternate")}${item(2, "Catan")}</items>`);
    assert.deepEqual(nearestHits("catan", hits, 3), ["2", "4", "3"]);
    const things = parseThings(
        `<items>${[[7, 3], [8, 90000]].map(([id, votes]) => `<item type="boardgame" id="${id}"><name type="primary" value="Catan"/><statistics><ratings><usersrated value="${votes}"/><average value="7"/></ratings></statistics></item>`).join("")}</items>`,
    );
    assert.deepEqual(rankGames("catan", things).map((g) => g.sourceId), ["8", "7"]);
});

test("unknown entities are left alone", () => assert.equal(plainText("A &foo; B &#233;"), "A &foo; B é"));

test("a collection is each owned game once", () => {
    const item = (id: number, name: string, own = 1) => `<item objecttype="thing" objectid="${id}" subtype="boardgame" collid="${id}"><name sortindex="5">${name}</name><yearpublished>2019</yearpublished><thumbnail>https://cf.geekdo-images.com/t.jpg</thumbnail><status own="${own}"/><numplays>0</numplays></item>`;
    const games = parseCollection(`<items totalitems="4">${item(2, "Zebra &amp; Co")}${item(1, "7 Wonders")}${item(1, "7 Wonders")}${item(3, "Sold", 0)}</items>`);
    assert.deepEqual(games.map((g) => [g.sourceId, g.name, g.year]), [["1", "7 Wonders", 2019], ["2", "Zebra & Co", 2019]]);
    assert.equal(parseCollection(`<items totalitems="1">${item(1, "1846")}</items>`)[0].name, "1846");
    assert.deepEqual(parseCollection(`<items totalitems="0"/>`), []);
    assert.throws(() => parseCollection("<errors><error><message>Invalid username specified</message></error></errors>"), NoSuchPlayerError);
    assert.throws(() => parseCollection("<message>Please wait</message>"));
});

test("plays are read with who was there and who won", () => {
    const { total, plays } = parsePlays(`<plays username="me" userid="1" total="205" page="1">
        <play id="9" date="2026-01-02" quantity="2" length="0"><item name="A" objecttype="thing" objectid="10"/><comments>Close &amp;amp; fun</comments>
        <players><player username="me" name="David" win="1"/><player username="" name="Sam" win="0"/><player username="" name="" win="0"/></players></play>
        <play id="8" date="0000-00-00" quantity="1" length="30"><item name="A" objecttype="thing" objectid="10"/></play>
        <play id="7" date="2025-12-31" quantity="1" length="30"><item name="A" objecttype="thing" objectid="10"/></play></plays>`);
    assert.equal(total, 205);
    assert.deepEqual(plays, [
        { id: "9", sourceId: "10", date: "2026-01-02", times: 2, minutes: null, notes: "Close & fun", players: [{ username: "me", name: "David", won: true }, { username: null, name: "Sam", won: false }] },
        { id: "7", sourceId: "10", date: "2025-12-31", times: 1, minutes: 30, notes: null, players: [] },
    ]);
    assert.deepEqual(parsePlays(`<plays username="me" userid="1" total="0" page="1"></plays>`), { total: 0, plays: [] });
});
