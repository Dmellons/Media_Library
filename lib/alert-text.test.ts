import assert from "node:assert/strict";
import { test } from "node:test";
import { isPushAddress, isWakingHour, messageFor } from "./alert-text";

const alert = (n: number) => ({ key: `k${n}`, text: `Thing ${n}.`, url: `/title/${n}` });

test("one thing opens its own page, and several make one message", () => {
    assert.equal(messageFor([]), null);
    assert.deepEqual(messageFor([alert(1)]), { title: "Media Library", body: "Thing 1.", url: "/title/1" });
    assert.deepEqual(messageFor([1, 2, 3, 4, 5, 6].map(alert)), { title: "6 things for you", body: "Thing 1.\nThing 2.\nThing 3.\nThing 4.\nAnd 2 more.", url: "/" });
});

test("nobody is woken", () => {
    const at = (hour: number) => new Date(2026, 11, 24, hour, 30);
    assert.deepEqual([5, 8, 9, 20, 21, 23].map((h) => isWakingHour(at(h))), [false, false, true, true, false, false]);
});

test("only browser makers' services are ever called", () => {
    for (const ok of ["https://fcm.googleapis.com/fcm/send/abc", "https://web.push.apple.com/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://wns2-by3p.notify.windows.com/w/?token=abc"]) assert.ok(isPushAddress(ok), ok);
    for (const bad of ["http://fcm.googleapis.com/x", "https://192.168.0.2/x", "https://localhost/x", "https://fcm.googleapis.com.example.com/x", "https://evilpush.apple.com/x", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", "nonsense"]) assert.ok(!isPushAddress(bad), bad);
});
