// App intro: the logo animation plays once per visit, never on sign-in/utility pages, never with reduced motion or
// data saver, and always gets out of the way (end, error, stall, tap, key, timeout, failsafe CSS).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import vm from "node:vm";
import { INTRO_HEAD_SCRIPT, INTRO_BODY_SCRIPT, INTRO_SRC, INTRO_SEEN_KEY, introSkippedPath } from "../../src/lib/intro.ts";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

function headEnv({ path = "/", reduced = false, saveData = false, seen = false } = {}) {
  const attrs = {}, store = seen ? { [INTRO_SEEN_KEY]: "1" } : {};
  const ctx = {
    location: { pathname: path },
    navigator: saveData ? { connection: { saveData: true } } : {},
    matchMedia: (q) => ({ matches: reduced && q.includes("reduce") }),
    sessionStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
    document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } },
  };
  ctx.window = ctx;
  vm.runInNewContext(INTRO_HEAD_SCRIPT, ctx);
  return { plays: attrs["data-intro"] === "play", store };
}

test("plays on a first visit to the landing page and app pages, then not again in the same visit", () => {
  for (const path of ["/", "/home", "/directory", "/p/some-profile"]) {
    const first = headEnv({ path });
    assert.equal(first.plays, true, path);
    assert.equal(first.store[INTRO_SEEN_KEY], "1");
  }
  assert.equal(headEnv({ seen: true }).plays, false);
});

test("never plays on sign-in, password, admin, unsubscribe or other utility pages", () => {
  for (const path of ["/login", "/signup", "/auth/callback", "/forgot-password", "/reset-password", "/mavs-admin/login",
    "/unsubscribe/abc", "/api/x", "/account-status", "/maintenance", "/legal/terms", "/accept/x", "/verify/x"]) {
    assert.equal(headEnv({ path }).plays, false, path);
    assert.equal(introSkippedPath(path), true, path);
  }
  assert.equal(introSkippedPath("/loginhelp"), false);   // prefix match is per path segment
});

test("respects reduced motion and data saver", () => {
  assert.equal(headEnv({ reduced: true }).plays, false);
  assert.equal(headEnv({ saveData: true }).plays, false);
});

test("a storage error (private mode, blocked storage) just skips the intro", () => {
  const ctx = { location: { pathname: "/" }, navigator: {}, matchMedia: () => ({ matches: false }),
    sessionStorage: { getItem() { throw new Error("blocked"); } }, document: { documentElement: { setAttribute() { throw new Error("no"); } } } };
  ctx.window = ctx;
  assert.doesNotThrow(() => vm.runInNewContext(INTRO_HEAD_SCRIPT, ctx));
});

// ---- body script, against a tiny fake DOM -----------------------------------------------------------------------
function bodyEnv({ mode = "play", playRejects = false } = {}) {
  const attrs = mode ? { "data-intro": mode } : {}, timers = [], appended = [];
  const el = (tag) => {
    const l = {};
    return { tag, attrs: {}, children: [], listeners: l, setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(c) { this.children.push(c); }, addEventListener(t, f) { (l[t] ??= []).push(f); },
      fire(t) { (l[t] ?? []).forEach((f) => f()); }, removed: false, remove() { this.removed = true; },
      play: () => (playRejects ? Promise.reject(new Error("blocked")) : Promise.resolve()) };
  };
  const docListeners = {};
  const ctx = {
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].cleared = true; },
    document: {
      documentElement: { getAttribute: (k) => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } },
      createElement: el, body: { appendChild: (c) => appended.push(c) },
      addEventListener: (t, f) => { (docListeners[t] ??= []).push(f); },
    },
  };
  vm.runInNewContext(INTRO_BODY_SCRIPT, ctx);
  const box = appended[0], video = box?.children[0];
  const run = (ms) => timers.filter((t) => t.ms === ms && !t.cleared).forEach((t) => t.f());
  return { attrs, timers, box, video, run, docListeners };
}

test("does nothing unless the head script chose to play", () => {
  assert.equal(bodyEnv({ mode: null }).box, undefined);
});

test("adds a muted, inline, autoplaying video and a Skip intro button", () => {
  const { box, video } = bodyEnv();
  assert.equal(box.className, "intro-splash");
  assert.equal(video.src, INTRO_SRC); assert.equal(video.muted, true); assert.equal(video.playsInline, true);
  assert.equal("muted" in video.attrs && "playsinline" in video.attrs, true);
  assert.equal(box.children[1].textContent, "Skip intro");
});

for (const [why, act] of [
  ["the video ends", (e) => e.video.fire("ended")],
  ["the video fails to load", (e) => e.video.fire("error")],
  ["the viewer taps", (e) => e.box.fire("click")],
  ["the viewer presses a key", (e) => e.docListeners.keydown.forEach((f) => f())],
  ["playback never starts (1.8 s)", (e) => e.run(1800)],
  ["the 6.5 s limit is reached", (e) => e.run(6500)],
]) {
  test(`gets out of the way when ${why}`, () => {
    const e = bodyEnv();
    act(e);
    assert.equal(e.attrs["data-intro"], "done");
    e.run(450);
    assert.equal(e.box.removed, true); assert.equal(e.attrs["data-intro"], undefined);
  });
}

test("a started video is not cut off by the stall check", () => {
  const e = bodyEnv();
  e.video.fire("playing"); e.run(1800);
  assert.equal(e.attrs["data-intro"], "play");
});

test("blocked autoplay ends the intro", async () => {
  const e = bodyEnv({ playRejects: true });
  await new Promise((r) => setImmediate(r));
  assert.equal(e.attrs["data-intro"], "done");
});

// ---- wiring ----------------------------------------------------------------------------------------------------
test("layout loads intro.css and both scripts with the CSP nonce", () => {
  const l = read("src/app/layout.tsx");
  assert.match(l, /import "\.\/intro\.css";/);
  assert.match(l, /<script nonce=\{nonce\} suppressHydrationWarning dangerouslySetInnerHTML=\{\{ __html: INTRO_HEAD_SCRIPT \}\} \/>/);
  assert.match(l, /<script nonce=\{nonce\} suppressHydrationWarning dangerouslySetInnerHTML=\{\{ __html: INTRO_BODY_SCRIPT \}\} \/><\/body>/);
  assert.ok(l.indexOf("INTRO_HEAD_SCRIPT }}") < l.indexOf("<link rel=\"manifest\""), "head script runs before anything else in <head>");
});

test("intro.css only acts while data-intro is set, and has a failsafe that hides it by itself", () => {
  const c = read("src/app/intro.css").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const rule of c.split("}").filter((r) => r.includes("{") && !r.trim().startsWith("@") && !r.includes("to{"))) {
    const sel = rule.split("{")[0].trim();
    if (!sel || sel.startsWith("to")) continue;
    assert.ok(/data-intro|^\.intro-/.test(sel), `scoped: ${sel}`);
  }
  assert.match(c, /animation:intro-failsafe \.4s ease 7s forwards/);
  assert.match(c, /@keyframes intro-failsafe\{to\{opacity:0;visibility:hidden;pointer-events:none\}\}/);
  assert.doesNotMatch(c, /!important/);
});

test("the video file ships, is small and is an MP4", () => {
  const p = new URL(`../../public${INTRO_SRC}`, import.meta.url);
  const size = statSync(p).size;
  assert.ok(size > 10_000 && size < 400_000, `size ${size}`);
  assert.equal(readFileSync(p).subarray(4, 8).toString("latin1"), "ftyp");
});

test("the intro never locks scrolling (if its script failed, the page must still work once the failsafe fades it)", () => {
  assert.doesNotMatch(read("src/app/intro.css").replace(/\/\*[\s\S]*?\*\//g, ""), /overflow/);
});

test("cover, intro box and video all start on the same first frame, so the launch screen's logo flows into the intro", () => {
  const c = read("src/app/intro.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(c, /html\[data-intro\]\{--intro-start:url\("data:image\/svg\+xml,/);
  assert.match(c, /html\[data-intro\]::after\{[^}]*background:#fff var\(--intro-start\) center\/contain no-repeat/);
  assert.match(c, /\.intro-splash\{[^}]*background:#fff var\(--intro-start\) center\/contain no-repeat/);
  assert.match(c, /\.intro-splash video\{[^}]*background:transparent/);
  assert.doesNotMatch(c, /url\(https?:/);   // nothing to download before it shows
});
