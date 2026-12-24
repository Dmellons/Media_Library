import assert from "node:assert/strict";
import { test } from "node:test";
import { csvLine, moneyLabel, readMoney, readOwned } from "./owned";

test("an amount is read as people type it", () => {
    assert.equal(readMoney("1,299"), "1299.00");
    assert.equal(readMoney("$1299.5"), "1299.50");
    for (const bad of ["", "free", "-5", "1.299,00", "10000000"]) assert.equal(readMoney(bad), null, bad);
    assert.equal(moneyLabel("1299.00"), "1,299");
    assert.equal(moneyLabel("1299.50"), "1,299.50");
});

test("details are checked, and lending has a day only while it is lent", () => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ condition: "shiny", purchaseDate: "2020-13-40", purchasePrice: "20", lentTo: " Robin ", lentAt: "", notes: " " })) form.set(k, v);
    assert.deepEqual(readOwned(form, "2026-12-24"), { condition: null, purchaseDate: null, purchasePrice: "20.00", purchaseLocation: null, lentTo: "Robin", lentAt: "2026-12-24", notes: null });
    form.set("lentTo", "");
    form.set("lentAt", "2026-01-01");
    assert.equal(readOwned(form, "2026-12-24").lentAt, null);
});

test("a spreadsheet runs nothing it is given", () => {
    assert.equal(csvLine(["Guitar", 'The "Black" one', "=1+1", "a,b", null, 1999]), 'Guitar,"The ""Black"" one",\'=1+1,"a,b",,1999');
});
