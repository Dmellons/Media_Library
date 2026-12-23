import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { expiryLabel, inviteState, isInviteToken } from "./invites";

const now = new Date("2026-12-23T12:00:00Z");
const inDays = (n: number) => new Date(now.getTime() + n * 24 * 60 * 60 * 1000);

test("an invitation works once, until it expires", () => {
    assert.equal(inviteState({ usedAt: null, expiresAt: inDays(1) }, now), "open");
    assert.equal(inviteState({ usedAt: null, expiresAt: now }, now), "expired");
    assert.equal(inviteState({ usedAt: inDays(-1), expiresAt: inDays(1) }, now), "used");
    assert.equal(inviteState({ usedAt: inDays(-3), expiresAt: inDays(-1) }, now), "used");
});

test("only something shaped like a token is looked up", () => {
    assert.ok(isInviteToken(randomBytes(24).toString("base64url")));
    for (const bad of ["", "short", "a".repeat(33), `${"a".repeat(31)}/`]) assert.equal(isInviteToken(bad), false);
});

test("says how long a link has left", () => {
    assert.equal(expiryLabel(inDays(14), now), "Expires in 14 days");
    assert.equal(expiryLabel(inDays(13.9), now), "Expires in 14 days");
    assert.equal(expiryLabel(inDays(0.5), now), "Expires within a day");
});
