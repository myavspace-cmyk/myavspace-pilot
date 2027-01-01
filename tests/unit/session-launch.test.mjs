// The early script runs before React and before the logo intro can paint.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import "./support/register.mjs";
const { INTRO_HEAD_SCRIPT } = await import("../../src/lib/intro.ts");
const { OPEN_KEY, SEEN_KEY, SESSION_REOPEN_MS } = await import("../../src/lib/auto-logout-browser.ts");

function launch({ cookie = false, open = null, seen = 0, path = "/schedule", blocked = false } = {}) {
  const attrs = new Map(cookie ? [["data-auth-cookie", ""]] : []);
  const root = {
    hasAttribute: (k) => attrs.has(k),
    setAttribute: (k, v) => attrs.set(k, v),
  };
  const sessionStorage = {
    getItem: (k) => { if (blocked) throw Error("blocked"); return k === OPEN_KEY ? open : null; },
    setItem: (k, v) => attrs.set(k, v),
  };
  const localStorage = { getItem: (k) => k === SEEN_KEY ? String(seen) : null };
  runInNewContext(INTRO_HEAD_SCRIPT, {
    document: { documentElement: root }, location: { pathname: path }, sessionStorage, localStorage,
    Date: { now: () => 1_000_000 }, window: {}, navigator: {},
  });
  return attrs;
}

test("a returning signed-in visit skips the intro and shows the session card immediately", () => {
  const attrs = launch({ cookie: true });
  assert.equal(attrs.get("data-session-launch"), "1");
  assert.equal(attrs.has("data-intro"), false);
});

test("an already confirmed recent tab skips both the intro and the card", () => {
  const attrs = launch({ cookie: true, open: "user", seen: 1_000_000 - SESSION_REOPEN_MS + 1 });
  assert.equal(attrs.has("data-session-launch"), false);
  assert.equal(attrs.has("data-intro"), false);
});

test("an old tab or blocked storage still skips the intro for signed-in visitors", () => {
  assert.equal(launch({ cookie: true, open: "user", seen: 1_000_000 - SESSION_REOPEN_MS }).has("data-session-launch"), true);
  assert.equal(launch({ cookie: true, blocked: true }).has("data-session-launch"), true);
});

test("signed-out visits retain the normal intro and sign-in pages skip it", () => {
  assert.equal(launch().get("data-intro"), "play");
  assert.equal(launch({ path: "/login" }).has("data-intro"), false);
});
