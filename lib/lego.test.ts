import assert from "node:assert/strict";
import { test } from "node:test";
import { bearsOut, isLegoProduct, namesSet, numbersIn, pictureAt, readBox, readCsv, readSetNumber, readSets, saysLego, setWords } from "./lego";

test("a set number is read however it is typed", () => {
    for (const typed of ["75192", " 75192 ", "#75192", "LEGO 75192", "Lego set 75192", "Set no. 75192"]) assert.equal(readSetNumber(typed), "75192");
    assert.equal(readSetNumber("75192-1"), "75192-1");
    for (const other of ["Millennium Falcon", "18+", "7541 pieces", "12", "", "Falcon 75192"]) assert.equal(readSetNumber(other), null);
});

test("a shop's name gives the set number and not the number of pieces", () => {
    assert.deepEqual(numbersIn("LEGO Icons Galaxy Explorer 10497 Building Kit (1,254 Pieces)"), ["10497"]);
    assert.deepEqual(numbersIn("LEGO Technic 42083 Bugatti Chiron 3599 pcs"), ["42083"]);
    assert.deepEqual(numbersIn("LEGO City Fire Station, Ages 6+"), []);
    assert.deepEqual(numbersIn("LEGO Speed 76917 Skyline, New 2023, 319-Piece"), ["76917", "2023"]);
});

test("a name bears a number out, and a misread digit is noticed", () => {
    assert.ok(namesSet("LEGO Icons Galaxy Explorer 10497", { name: "Galaxy Explorer" }));
    assert.ok(!namesSet("LEGO Icons Galaxy Explorer 42083", { name: "Bugatti Chiron" }));
    const box = { number: "42083", name: "", theme: "", pieces: 3599 };
    assert.ok(bearsOut(box, { name: "Bugatti Chiron", pieces: 3599 }));
    assert.ok(!bearsOut({ ...box, pieces: null }, { name: "Bugatti Chiron", pieces: 3599 }));
});

test("Lego films, games and books are not sets", () => {
    const toy = { kind: "board_game", format: "board_game" };
    assert.ok(isLegoProduct("LEGO Star Wars 75192", "Toys & Games", toy));
    assert.ok(!isLegoProduct("The LEGO Movie (Blu-ray)", "", { kind: "screen", format: "bluray" }));
    assert.ok(!isLegoProduct("LEGO Star Wars: The Skywalker Saga", "Video Games", { kind: "screen", format: null }));
    assert.ok(!isLegoProduct("The LEGO Ideas Book", "", { kind: "book", format: null }));
    assert.ok(!isLegoProduct("Wingspan Board Game", "", toy));
});

test("what a model reads on a box", () => {
    assert.deepEqual(readBox('```json\n{"number": "75192", "title": "LEGO Millennium Falcon", "theme": "Star Wars", "pieces": 7541}\n```'), { number: "75192", name: "Millennium Falcon", theme: "Star Wars", pieces: 7541 });
    assert.deepEqual(readBox('{"number": 10497, "title": "", "pieces": "1,254 pcs"}'), { number: "10497", name: "", theme: "", pieces: 1254 });
    // An age is no set number.
    assert.equal(readBox('{"number": "18+", "title": "", "theme": "City", "pieces": null}'), null);
    assert.equal(readBox("I cannot tell."), null);
    assert.ok(saysLego('{"title": "Millennium Falcon", "type": "LEGO", "number": "75192"}'));
    assert.ok(!saysLego('{"title": "The Lego Movie", "type": "movie"}'));
});

test("a picture is asked for at a size of Rebrickable's", () => {
    assert.equal(pictureAt("https://cdn.rebrickable.com/media/sets/75192-1/30881.jpg", "250x250p"), "https://cdn.rebrickable.com/media/thumbs/sets/75192-1/30881.jpg/250x250p.jpg");
    assert.equal(pictureAt("https://example.com/a.jpg", "250x250p"), "https://example.com/a.jpg");
});

test("a search leaves out the word Lego", () => assert.deepEqual(setWords("LEGO Star-Wars"), ["star", "wars"]));

test("a CSV file with quotes, commas and line breaks", () => {
    assert.deepEqual(readCsv('\uFEFFa,b,c\r\n1,"two, ""2""",\r\n"line\nbreak",,3'), [{ a: "1", b: 'two, "2"', c: "" }, { a: "line\nbreak", b: "", c: "3" }]);
    assert.deepEqual(readCsv(""), []);
});

test("sets get their theme's whole name", () => {
    const themes = "id,name,parent_id\n158,Star Wars,\n171,UCS,158\n9,Loop,9\n";
    const sets = 'set_num,name,year,theme_id,num_parts,img_url\n75192-1,"Falcon, Big",2017,171,7541,https://example.com/a.jpg\n1-1,Odd,,777,0,\n2-1,Round,2000,9,5,javascript:x\n';
    const [falcon, odd, round] = readSets(sets, themes);
    assert.deepEqual(falcon, { setNum: "75192-1", name: "Falcon, Big", year: 2017, theme: "Star Wars › UCS", pieces: 7541, imageUrl: "https://example.com/a.jpg" });
    assert.deepEqual([odd.year, odd.theme, odd.pieces, odd.imageUrl, round.imageUrl], [null, null, 0, null, null]);
});
