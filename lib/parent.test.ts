import assert from "node:assert/strict";
import { test } from "node:test";
import { parentOf } from "./parent";

test("the tabs have nothing above them", () => {
    for (const tab of ["/", "/library", "/shelf", "/discover"]) assert.equal(parentOf(tab), null);
});

test("every other screen leads to the one above it", () => {
    assert.equal(parentOf("/title/abc/season/2"), "/title/abc");
    assert.equal(parentOf("/title/abc"), "/library");
    assert.equal(parentOf("/shelf/scan"), "/shelf");
    assert.equal(parentOf("/settings/plex"), "/settings");
    assert.equal(parentOf("/friends/abc"), "/friends");
    assert.equal(parentOf("/things/abc"), "/things");
    assert.equal(parentOf("/things"), "/shelf");
    assert.equal(parentOf("/lego/add"), "/lego");
    assert.equal(parentOf("/lego"), "/shelf");
    assert.equal(parentOf("/friends"), "/");
    assert.equal(parentOf("/settings"), "/");
});
