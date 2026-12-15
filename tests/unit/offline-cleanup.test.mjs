// Offline cleanup, cross-tab coordination, service worker and entry points (src/lib/offline-idb.ts, offline-entry.ts,
// public/offline/*). Fake IndexedDB / caches / worker registry; the real sw.js runs in a simulated worker scope.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { purgeOfflineDevice, PURGE_PENDING, PURGED_AT, OFFLINE_DB } from "../../src/lib/offline-idb.ts";
import { offlineShowsForCrew, offlineShowsForStaff } from "../../src/lib/offline-entry.ts";

// ---- fake IndexedDB: deleteDatabase can succeed, be blocked (then maybe succeed later) or fail ----
function fakeIDB(mode, { lateSuccessMs = null } = {}) {
  const data = new Map([["owner", "u1"], ["key", {}], ["snap:E", { ct: 1 }]]); const log = [];
  const req = () => ({ onsuccess: null, onerror: null, onblocked: null, onupgradeneeded: null, result: undefined, error: null });
  const db = { onversionchange: null, close: () => log.push("close"), transaction: () => {
    const t = { oncomplete: null, onerror: null, objectStore: () => ({
      get: (k) => { const r = req(); r.result = data.get(k); return r; }, put: (v, k) => { data.set(k, v); return req(); },
      delete: (k) => { data.delete(k); return req(); }, getAllKeys: () => { const r = req(); r.result = [...data.keys()]; return r; } }) };
    setTimeout(() => t.oncomplete?.(), 0); return t; } };
  let pendingDelete = false;
  return { data, log, deleteDatabase: (name) => { log.push(`delete:${name}`); const r = req(); if (mode === "blocked") pendingDelete = true;
      setTimeout(() => { if (mode === "ok") { data.clear(); r.onsuccess?.(); } else if (mode === "error") r.onerror?.(); else { r.onblocked?.();
        if (lateSuccessMs !== null) setTimeout(() => { data.clear(); r.onsuccess?.(); }, lateSuccessMs); } }, 0); return r; },
    open: () => { const r = req(); if (pendingDelete) { log.push("open-waits-behind-delete"); return r; } setTimeout(() => { r.result = db; r.onsuccess?.(); }, 0); return r; } };
}
const fakeCaches = (keys) => { const k = new Set(keys); return { k, keys: async () => [...k], delete: async (x) => k.delete(x) }; };
const fakeSW = (scopes) => { const s = new Set(scopes); return { s, getRegistrations: async () => [...s].map((scope) => ({ scope, unregister: async () => s.delete(scope) })) }; };
const memStore = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const bc = () => { const sent = []; class BC { constructor(n) { this.n = n; } postMessage(m) { sent.push([this.n, m]); } close() {} } return { BC, sent }; };

test("purge: database, shell caches and the /offline/ worker removed; other tabs told; other caches and workers untouched", async () => {
  const idb = fakeIDB("ok"), caches = fakeCaches(["offline-shell-v1", "offline-shell-v0", "next-data"]), sw = fakeSW(["https://a.test/offline/", "https://a.test/other/"]), storage = memStore(), { BC, sent } = bc();
  storage.setItem(PURGE_PENDING, "1");
  const r = await purgeOfflineDevice({ idb, caches, sw, storage, BC, waitMs: 20 });
  assert.deepEqual(r, { complete: true, database: "deleted", caches: true, worker: true });
  assert.deepEqual([...caches.k], ["next-data"]); assert.deepEqual([...sw.s], ["https://a.test/other/"]);
  assert.equal(storage.getItem(PURGE_PENDING), null); assert.deepEqual(sent, [["mavs-offline", { type: "purge" }]]);
  assert.ok(idb.log.includes(`delete:${OFFLINE_DB}`));
});
test("blocked deletion is NOT success: records (encryption key included) are cleared BEFORE the delete request, so nothing stays readable; retry scheduled", async () => {
  const idb = fakeIDB("blocked"), storage = memStore();
  const r = await purgeOfflineDevice({ idb, caches: fakeCaches([]), sw: fakeSW([]), storage, BC: undefined, waitMs: 20 });
  assert.equal(r.complete, false); assert.equal(r.database, "blocked-cleared");
  assert.equal(idb.data.size, 0, "every record cleared (owner, key, copies)"); assert.equal(storage.getItem(PURGE_PENDING), "1");
  assert.ok(!idb.log.includes("open-waits-behind-delete"), "records cleared before deletion was requested (real IndexedDB queues opens behind a pending delete)");
  assert.ok(Number(storage.getItem(PURGED_AT)) > 0, "purge marker for suspended tabs");
});
test("blocked, then released within the wait: counts as deleted", async () => {
  const r = await purgeOfflineDevice({ idb: fakeIDB("blocked", { lateSuccessMs: 5 }), caches: fakeCaches([]), sw: fakeSW([]), storage: memStore(), waitMs: 50 });
  assert.deepEqual([r.complete, r.database], [true, "deleted"]);
});
test("deletion error or a cache/worker failure leaves the purge pending for the next page load", async () => {
  const s1 = memStore(); assert.equal((await purgeOfflineDevice({ idb: fakeIDB("error"), caches: fakeCaches([]), sw: fakeSW([]), storage: s1, waitMs: 10 })).complete, false); assert.equal(s1.getItem(PURGE_PENDING), "1");
  const s2 = memStore(); const badCaches = { keys: async () => { throw new Error("x"); } };
  const r = await purgeOfflineDevice({ idb: fakeIDB("ok"), caches: badCaches, sw: fakeSW([]), storage: s2, waitMs: 10 });
  assert.deepEqual([r.complete, r.caches], [false, false]); assert.equal(s2.getItem(PURGE_PENDING), "1");
});
test("pages: pending purge retried first; feature off purges; sign-out form purges; another account -> tell tabs, purge", () => {
  const c = readFileSync("src/app/OfflineCleanup.tsx", "utf8");
  assert.match(c, /if \(pending \|\| !enabled\) \{ await purgeOfflineDevice\(\); return; \}/);
  assert.match(c, /pathname === "\/auth\/signout"\) void purgeOfflineDevice\(\)/);
  assert.match(c, /announce\(\{ type: "account", userId: b\.userId \}\); await purgeOfflineDevice\(\); return;/);
  assert.match(c, /finally \{ db\?\.close\(\); \}/, "never leaves a connection open (would block deletion)");
  assert.match(readFileSync("src/lib/offline-idb.ts", "utf8"), /r\.result\.onversionchange = \(\) => r\.result\.close\(\);/);
});
test("open offline page: cleared at once by a purge or a different account from another tab; re-checks on focus/visibility/reconnect", () => {
  const a = readFileSync("public/offline/app.mjs", "utf8");
  assert.match(a, /new BroadcastChannel\("mavs-offline"\)/); assert.match(a, /if \(e\.data\?\.type === "purge"\) \{ clearView\(\); return; \}/);
  assert.match(a, /if \(e\.data\.userId !== \(await kv\.get\("owner"\)\)\) \{ await wipeAll\(kv\); clearView\(\); \}/);
  for (const ev of [/addEventListener\("online", recheck\)/, /addEventListener\("focus", recheck\)/, /visibilitychange/]) assert.match(a, ev);
  assert.match(a, /conn\.onversionchange = \(\) => \{ conn\.close\(\); conn = null; render\(\[\]\); \}/);
});

// ---- the real service worker in a simulated worker scope ----
function runSW() {
  const handlers = {}, store = new Map(), cacheNames = new Set(["offline-shell-v0", "other-app-cache"]), net = [];
  const cache = { addAll: async (l) => l.forEach((p) => store.set(p, `net:${p}`)), put: async (k, r) => store.set(k, r) };
  const caches = { open: async (n) => { cacheNames.add(n); return cache; }, keys: async () => [...cacheNames], delete: async (n) => cacheNames.delete(n), match: async (k) => store.get(k) };
  const fetchImpl = async (req) => { net.push(req.url); return { ok: true, status: 200, type: "basic", redirected: false, clone() { return this; } }; };
  const self = { location: { origin: "https://app.test" }, addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting() {}, clients: { claim() {} } };
  vm.runInNewContext(readFileSync("public/offline/sw.js", "utf8"), { self, caches, fetch: fetchImpl, URL, Promise });
  const fire = async (url, method = "GET") => { let responded = null; const e = { request: { url, method }, respondWith: (p) => { responded = p; } };
    handlers.fetch(e); if (responded) await responded; return responded !== null; };
  return { handlers, store, cacheNames, net, fire, caches };
}
test("service worker caches exactly the four shell files and nothing else", async () => {
  const sw = runSW(); let waited; sw.handlers.install({ waitUntil: (p) => { waited = p; } }); await waited;
  assert.deepEqual([...sw.store.keys()].sort(), ["/offline/app.mjs", "/offline/core.mjs", "/offline/index.html", "/offline/styles.css"]);
});
test("service worker never intercepts API, pages, data, query variants, other origins or non-GET", async () => {
  const sw = runSW();
  for (const u of ["https://app.test/api/offline/snapshot?event=x", "https://app.test/api/offline/status", "https://app.test/", "https://app.test/events/1",
    "https://app.test/offline/app.mjs?v=2", "https://app.test/offline/secret.json", "https://evil.test/offline/app.mjs", "https://app.test/offline/"])
    assert.equal(await sw.fire(u), false, u);
  assert.equal(await sw.fire("https://app.test/offline/app.mjs", "POST"), false);
  assert.equal(await sw.fire("https://app.test/offline/app.mjs"), true);
});
test("service worker stores only clean same-origin 200s, keyed by path; update deletes the previous shell cache", async () => {
  const sw = runSW(); sw.store.clear();
  await sw.fire("https://app.test/offline/core.mjs"); await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual([...sw.store.keys()], ["/offline/core.mjs"]);
  const src = readFileSync("public/offline/sw.js", "utf8");
  assert.match(src, /if \(r\.ok && r\.status === 200 && r\.type === "basic" && !r\.redirected\)/);
  let waited; sw.handlers.activate({ waitUntil: (p) => { waited = p; } }); await waited;
  assert.equal(sw.cacheNames.has("offline-shell-v0"), false, "old shell cache deleted on update"); assert.ok(sw.cacheNames.has("offline-shell-v1"));
});

// ---- entry points ----
test("which shows get a Save button: today/tomorrow only, one per show (overlapping bookings), confirmed only for crew", () => {
  const rows = [{ event_id: "A", status: "confirmed", date: "2026-12-21", title: "Gala" }, { event_id: "B", status: "confirmed", date: "2026-12-20", title: "Summit" },
    { event_id: "B", status: "confirmed", date: "2026-12-21", title: "Summit" }, { event_id: "C", status: "sent", date: "2026-12-20", title: "Offer only" },
    { event_id: "D", status: "confirmed", date: "2026-12-22", title: "Later" }];
  assert.deepEqual(offlineShowsForCrew(rows, "2026-12-20"), [{ eventId: "B", name: "Summit" }, { eventId: "A", name: "Gala" }]);
  const evs = [{ id: "x", name: "Running", start_date: "2026-12-18", end_date: "2026-12-20" }, { id: "y", name: "Tomorrow", start_date: "2026-12-21", end_date: null },
    { id: "z", name: "Next week", start_date: "2026-12-27", end_date: "2026-12-28" }, { id: "w", name: "Over", start_date: "2026-12-10", end_date: "2026-12-19" }];
  assert.deepEqual(offlineShowsForStaff(evs, "2026-12-20").map((e) => e.eventId), ["x", "y"]);
});
test("Save buttons only when offline access is on: Show Day, freelancer home, schedule, staff home", () => {
  assert.match(readFileSync("src/app/events/[id]/day/page.tsx", "utf8"), /\{offlineEnabled\(\) && <SaveOffline eventId=\{id\} \/>\}/);
  assert.match(readFileSync("src/app/FreelancerHome.tsx", "utf8"), /\{offlineEnabled\(\) && offlineShowsForCrew\(/);
  assert.match(readFileSync("src/app/schedule/page.tsx", "utf8"), /\{mode === "me" && offlineEnabled\(\) && \(\(\) => \{/);
  const home = readFileSync("src/app/page.tsx", "utf8");
  assert.match(home, /\{offlineEnabled\(\) && staffToday && offlineShowsForStaff\(list, staffToday\)/);
  assert.match(home, /const staffToday = offlineEnabled\(\) \? platformToday/, "no extra query while off");
});
test("Save: stores only a complete, matching copy (interrupted or wrong download stores nothing); tells tabs on account change", () => {
  const s = readFileSync("src/app/SaveOffline.tsx", "utf8");
  const order = ["const snap = await r.json();", 'if (!snap || snap.eventId !== eventId || typeof snap.userId !== "string") throw', "await store.bindUser(snap.userId);", "await store.save(snap, Date.now());"];
  let at = -1; for (const o of order) { const i = s.indexOf(o); assert.ok(i > at, o); at = i; }
  assert.match(s, /announce\(\{ type: "account", userId: snap\.userId \}\)/); assert.match(s, /finally \{ db\.close\(\); \}/);
});

test("suspended or offline tab: a purge it missed is seen on resume (shared marker); nothing shown while a purge is pending", () => {
  const a = readFileSync("public/offline/app.mjs", "utf8");
  assert.match(a, /localStorage\.getItem\("mavs-offline-purge-pending"\) === "1" \|\| Number\(localStorage\.getItem\("mavs-offline-purged-at"\) \?\? 0\) >= LOADED_AT/);
  assert.match(a, /const show = async \(\) => \{\n    if \(purgedSinceLoad\(\)\) \{ clearView\(\); return; \}/);
  assert.match(a, /addEventListener\("storage"/); assert.match(a, /addEventListener\("pageshow"/);
  const idb = readFileSync("src/lib/offline-idb.ts", "utf8");
  assert.ok(idb.indexOf("store?.setItem(PURGED_AT") < idb.indexOf("announce({ type: \"purge\" }"), "marker set before anything else");
});
