import assert from "node:assert/strict";
import { test } from "node:test";
import { contentSecurityPolicy } from "./content-policy";

const directive = (policy: string, name: string) => policy.split("; ").find((d) => d.startsWith(`${name} `));

test("the live site runs only its own scripts, those with the page's nonce, and Cloudflare's analytics", () => {
    const policy = contentSecurityPolicy("abc", false);
    assert.equal(directive(policy, "script-src"), "script-src 'self' 'nonce-abc' https://static.cloudflareinsights.com/beacon.min.js/");
    assert.equal(directive(policy, "style-src"), "style-src 'self' 'nonce-abc'");
    assert.equal(directive(policy, "connect-src"), "connect-src 'self' https://cloudflareinsights.com");
});

test("only the dev server may use eval", () => {
    assert.match(directive(contentSecurityPolicy("abc", true), "script-src")!, /'unsafe-eval'/);
    assert.doesNotMatch(contentSecurityPolicy("abc", false), /unsafe-eval/);
});
