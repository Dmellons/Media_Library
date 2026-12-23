import assert from "node:assert/strict";
import { test } from "node:test";
import { contentSecurityPolicy } from "./content-policy";

const directive = (policy: string, name: string) => policy.split("; ").find((d) => d.startsWith(`${name} `));

test("the live site runs only its own scripts and those with the page's nonce", () => {
    const policy = contentSecurityPolicy("abc", false);
    assert.equal(directive(policy, "script-src"), "script-src 'self' 'nonce-abc'");
    assert.equal(directive(policy, "style-src"), "style-src 'self' 'nonce-abc'");
    assert.equal(directive(policy, "connect-src"), "connect-src 'self'");
});

test("only the dev server may use eval", () => {
    assert.match(directive(contentSecurityPolicy("abc", true), "script-src")!, /'unsafe-eval'/);
    assert.doesNotMatch(contentSecurityPolicy("abc", false), /unsafe-eval/);
});
