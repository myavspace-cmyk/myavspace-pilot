// Auto logout after inactivity: the real proxy, routes and Settings action against an in-memory auth server.
// The open-page timer, tabs and "You're still logged in" are checked in a browser by tests/browser/auto-logout-check.mjs.
(await import("node:module")).register("./auto-logout-support/hooks.mjs", import.meta.url);
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.supabase.co"; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "test";
const L = await import("../../src/lib/auto-logout.ts");
const { world, reset, USER, SESSION_COOKIE } = await import("./auto-logout-support/world.mjs");
const { Browser, loadApp } = await import("./auto-logout-support/browser.mjs");
const app = await loadApp();
const MIN = 60_000;
const INACTIVE = "/login?reason=inactive";

beforeEach(() => { reset(); mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-04T15:00:00Z") }); });
afterEach(() => mock.timers.reset());
const later = (min) => mock.timers.tick(min * MIN);

test("the choices are 15 minutes, 30 minutes, 1 hour, 4 hours and, where permitted, Off", () => {
  assert.deepEqual(L.choicesFor(true).map((c) => L.AUTO_LOGOUT_LABEL[c]), ["15 minutes", "30 minutes", "1 hour", "4 hours", "Off"]);
  assert.deepEqual(L.choicesFor(false), ["15", "30", "60", "240"]);
  assert.equal(L.effectiveChoice(undefined, true), "off", "nothing changes for members until they choose");
  assert.equal(L.effectiveChoice(undefined, false), "240");
  assert.equal(L.effectiveChoice("off", false), "240");
  for (const v of ["5", "99999", "constructor", "", null]) assert.equal(L.savedMinutes(v), null);
});

for (const [choice, min] of [["15", 15], ["30", 30], ["60", 60], ["240", 240]]) {
  test(`${L.AUTO_LOGOUT_LABEL[choice]}: open just before, normal sign-in required from then on`, async () => {
    const b = new Browser(app).signIn();
    assert.deepEqual(await b.choose(choice), { ok: true });
    later(min - 1);
    assert.equal((await b.go("/settings")).next, true);
    later(1);
    const r = await b.go("/settings");
    assert.equal(r.location, INACTIVE);
    assert.equal(world.sessions.size, 0, "the session is ended on the auth server, not just hidden");
    assert.ok(!b.jar.has(SESSION_COOKIE));
    assert.equal((await b.go("/settings")).location, "/login", "still signed out on the next try");
  });
}

test("activity extends the session; loading pages or background requests alone do not", async () => {
  const b = new Browser(app).signIn(); await b.choose("15");
  for (let i = 0; i < 4; i++) { later(10); assert.equal((await b.go("/api/session-activity", "POST", "{}")).status, 200); }
  later(10); assert.equal((await b.go("/api/notifications/unread")).next, true);
  later(5); assert.equal((await b.go("/api/notifications/unread")).location, INACTIVE);
});

test("a late activity report can't bring an expired session back", async () => {
  const b = new Browser(app).signIn(); await b.choose("15"); later(15);
  assert.equal((await b.go("/api/session-activity", "POST", "{}")).location, INACTIVE);
  assert.equal(world.sessions.size, 0);
});

test("Off, or never chosen: no inactivity limit, and the normal session rules still apply", async () => {
  const b = new Browser(app).signIn();
  later(60 * 24 * 7); assert.equal((await b.go("/settings")).next, true);
  assert.deepEqual(await b.choose("off"), { ok: true });
  later(60 * 24 * 7); assert.equal((await b.go("/settings")).next, true);
  world.sessions.clear();  // expired or revoked on the auth server
  assert.equal((await b.go("/settings")).location, "/login");
  assert.equal((await b.go("/api/session-activity")).location, "/login");
});

test("reopening: a valid session continues with no password; an ended one can't", async () => {
  const b = new Browser(app).signIn(); await b.choose("60"); later(59);
  assert.equal((await b.go("/")).next, true);
  assert.deepEqual(JSON.parse((await b.go("/api/session-activity", "POST", "{}")).body), { signedIn: true });
  later(59); assert.equal((await b.go("/")).next, true);
  later(1); assert.equal((await b.go("/")).location, INACTIVE, "the home page goes to sign-in, not the public landing page");
});

test("signing in again works, even with an old activity time left behind", async () => {
  const b = new Browser(app).signIn(); await b.choose("15"); later(600);
  await b.go("/"); b.signIn(USER, Date.now());
  assert.equal((await b.go("/")).next, true);
  later(15); assert.equal((await b.go("/")).location, INACTIVE, "the choice is remembered on this device");
});

test("auto logout ends this device's session only; the Sign out button works as before", async () => {
  const phone = new Browser(app).signIn(), laptop = new Browser(app).signIn();
  await laptop.choose("15"); later(15); await laptop.go("/");
  assert.equal((await phone.go("/")).next, true);
  laptop.signIn();
  const r = await laptop.go("/auth/signout?reason=inactive", "POST");
  assert.deepEqual([r.status, r.location], [303, INACTIVE]);
  assert.equal((await phone.go("/")).next, true);
  laptop.signIn();
  assert.equal((await laptop.go("/auth/signout", "POST")).location, "/login");
  assert.deepEqual(world.calls.filter((c) => c[0] === "signOut").at(-1), ["signOut", "global"]);
});

test("two people on one device keep their own choice", async () => {
  const other = "9b00aa22-0000-4000-8000-000000000002";
  const b = new Browser(app).signIn(); await b.choose("15");
  b.signIn(other); later(60); assert.equal((await b.go("/")).next, true);
  b.signIn(USER); later(15); assert.equal((await b.go("/")).location, INACTIVE);
});

test("administrators: Off is refused, including when it can't be checked, and 4 hours applies until they choose", async () => {
  world.admins.add(USER);
  const b = new Browser(app).signIn();
  assert.equal((await b.choose("off")).ok, false);
  assert.ok(!b.jar.has(L.autoLogoutCookie(USER)));
  await b.go("/api/session-activity", "POST", '{"adminDefault":true}');
  later(239); assert.equal((await b.go("/")).next, true);
  later(1); assert.equal((await b.go("/admin/signups?x=1")).location, "/mavs-admin/login?next=%2Fadmin%2Fsignups%3Fx%3D1&reason=inactive");
  b.signIn(); await b.choose("15");
  await b.go("/api/session-activity", "POST", '{"adminDefault":true}');
  later(15); assert.equal((await b.go("/")).location, INACTIVE, "the default never lengthens a shorter choice");
  world.admins.clear(); world.adminLookupFails = true; b.signIn();
  assert.equal((await b.choose("off")).ok, false);
});

test("administrators: the existing lock, expiry, two-step and not-an-admin rules still decide every admin page", async () => {
  world.admins.add(USER);
  const b = new Browser(app).signIn(); await b.choose("240");
  assert.equal((await b.go("/admin/signups")).next, true);
  for (const [state, to] of [["locked", "/mavs-admin/verify?mode=unlock&next="], ["expired", "/mavs-admin/login?next="], ["mfa", "/mavs-admin/verify?next="], ["login", "/mavs-admin/login?next="]]) {
    world.adminGate = state;
    await b.go("/api/session-activity", "POST", '{"adminDefault":true}');
    assert.ok((await b.go("/admin/signups")).location.startsWith(to), `${state}: continuing a session doesn't open admin pages`);
  }
  world.admins.clear();
  assert.equal((await b.go("/admin/signups")).location, "/");
  const idle = readFileSync("src/app/AdminIdle.tsx", "utf8");
  assert.match(idle, /const IDLE_MS = 15 \* 60_000;/);
  assert.match(readFileSync("src/app/Shell.tsx", "utf8"), /\{inAdmin && <AdminIdle \/>\}/);
});

test("public pages and sign-in links: an expired session is cleared without getting in the way", async () => {
  const b = new Browser(app).signIn(); await b.choose("15"); later(15);
  assert.equal((await b.go("/auth/callback?code=x")).next, true);
  assert.equal(world.sessions.size, 1, "a sign-in in progress is not interrupted");
  assert.equal((await b.go("/login")).next, true);
  assert.ok(!b.jar.has(SESSION_COOKIE));
});

test("the session cookie is removed even when the auth server can't be reached", async () => {
  const b = new Browser(app).signIn(); await b.choose("15"); later(15); world.authDown = true;
  assert.equal((await b.go("/")).location, INACTIVE);
  assert.ok(!b.jar.has(SESSION_COOKIE));
  assert.ok(L.isSessionCookie("sb-abc-auth-token.1") && !L.isSessionCookie("sb-abc-auth-token-code-verifier"));
});

test("unexpected times: future stamps are ignored, missing times count as expired", () => {
  const now = Date.now(), base = { minutes: 15, now };
  assert.equal(L.idleExpired({ ...base, lastActive: String(now + 60 * MIN), signedIn: now - 20 * MIN }), true);
  assert.equal(L.idleExpired({ ...base, lastActive: "abc", signedIn: null }), true);
  assert.equal(L.signedInAt("junk"), null); assert.equal(L.signedInAt("a.b.c"), null);
});

test("cookies: readable only by the server, whole site, one year", async () => {
  const b = new Browser(app).signIn();
  const { set } = await b.go("/test/set-auto-logout", "POST", "30");
  for (const c of set) { assert.equal(c.httpOnly, true, c.name); assert.equal(c.sameSite, "lax"); assert.equal(c.path, "/"); assert.equal(c.maxAge, L.COOKIE_MAX_AGE); }
  assert.deepEqual(set.map((c) => c.name).sort(), ["auto_logout_3f2a9c11", "last_active"]);
});

test("wording", () => {
  const t = readFileSync("src/app/AutoLogout.tsx", "utf8");
  for (const s of ["You&apos;re still logged in", "Continue session", "Log out"]) assert.ok(t.includes(s), s);
  assert.match(readFileSync("src/app/settings/AutoLogoutPicker.tsx", "utf8"), /Auto logout after inactivity/);
  assert.equal(L.logoutMessage("<b>x</b>"), undefined, "only our own messages are shown");
});

test("reopened sessions show the same resolved workspace identity as the shell", () => {
  const shell = readFileSync("src/app/Shell.tsx", "utf8");
  const host = readFileSync("src/app/AutoLogoutHost.tsx", "utf8");
  const dialog = readFileSync("src/app/AutoLogout.tsx", "utf8");
  const css = readFileSync("src/app/auto-logout.css", "utf8");
  assert.match(shell, /<AutoLogoutHost admin=\{!!adm\} brand=\{brand\} \/>/);
  assert.match(host, /brand=\{\{ kind: brand\.kind, name: brand\.name, logoUrl: brand\.logoUrl, logoDarkUrl: brand\.logoDarkUrl \}\}/);
  assert.match(dialog, /<SessionIdentity key=/);
  assert.match(dialog, /src=\{brand\.logoUrl\} alt=\{brand\.name\} onError=/);
  assert.match(dialog, /\{brand\.name\}/);
  assert.match(dialog, /al-brand-initials/);
  assert.match(css, /\/brand-logo\/watermark\.png/);
  assert.match(css, /\/brand-logo\/watermark-dark\.png/);
});

test("session confirmation distinguishes ended sessions from verification failures", () => {
  const dialog = readFileSync("src/app/AutoLogout.tsx", "utf8");
  const browser = readFileSync("src/lib/auto-logout-browser.ts", "utf8");
  const proxy = readFileSync("src/proxy.ts", "utf8");
  assert.match(dialog, /checkSession\("GET"\)\.then\(ok =>/);
  assert.match(dialog, /if \(ok === false\) \{ setExpired\(true\); return; \}/);
  assert.match(dialog, /setUncertain\(true\)/);
  assert.match(browser, /if \(!r\.ok\) return null/);
  assert.match(proxy, /AuthRetryableFetchError/);
  assert.match(proxy, /status: 503/);
});
