// Offline phase 1 server side and device store (src/lib/offline-server.ts, offline-store.ts, offline-gate.ts, API routes).
// Fake Supabase and in-memory storage; real WebCrypto. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeSupabase } from "./support/fake-supabase.mjs";
import { loadSnapshot, offlineStatus, endOfDay } from "../../src/lib/offline-server.ts";
import { OfflineStore, memoryKV } from "../../src/lib/offline-store.ts";
import { offlineEnabled, createUserLimiter } from "../../src/lib/offline-gate.ts";

const EV = "3f2b8c1e-1d2a-4c3b-9e8f-0a1b2c3d4e5f", T = "2026-12-20", T1 = "2026-12-21", H = 3_600_000, NOW = Date.UTC(2026, 11, 20, 15);
const ok = (data) => ({ data, error: null }), bad = { data: null, error: { message: "boom" } };
const ROSTER = [
  { offer_id: "a", position: "A1", work_date: T, call_time: "07:00", crew_name: "Ann", status: "confirmed", team_org: "L1" },
  { offer_id: "b", position: "A1", work_date: T, call_time: "07:00", crew_name: "Bo", status: "confirmed", team_org: "L2" },
  { offer_id: "c", position: "V1", work_date: T1, call_time: "06:00", crew_name: "Cy", status: "confirmed", team_org: "P" },
  { offer_id: "d", position: "S", work_date: "2026-12-29", call_time: "06:00", crew_name: "Di", status: "confirmed", team_org: "L1" },
  { offer_id: "e", position: "S", work_date: T, call_time: "06:00", crew_name: "Ed", status: "declined", team_org: "L1" }];
const PHONES = ROSTER.map((r) => ({ offer_id: r.offer_id, phone: `+1 555 ${r.offer_id}` }));
function sb({ role = "production", tech = false, coordinator = {}, leadScopes = [], kinds = [], user = { id: "u1" }, over = {}, rpcOver = {} } = {}) {
  return fakeSupabase({ user,
    tables: { events: ok({ id: EV, name: "Summit", venue: "Lakeside", production_org: "P", production: { name: "Northstar" } }),
      memberships: ok(kinds.map(([org_id, kind]) => ({ org_id, orgs: { kind } }))),
      offers: ok([{ id: "o1", call_time: null, hours: null, location: "Dock", change_pending: false, staffing_requests: { position: "A1", work_date: T, call_time: "07:00", hours: 10, room: "Hall" } }]),
      staffing_requests: ok([{ id: "r1", position: "A1", work_date: T, headcount: 3, status: "routed", labor_org: "L1" }, { id: "r2", position: "A1", work_date: T, headcount: 1, status: "routed", labor_org: "L2" }]),
      gear_sections: ok([{ id: "s1", label: "Audio" }]), gear_lines: ok([{ section_id: "s1", qty: 2, status: "packed" }, { section_id: "s1", qty: 1, status: "packed" }]), ...over },
    rpc: { event_role: ok(role), pilot_today: ok(T), is_inhouse_tech: ok(tech), sees_gear: ok(true), event_roster: ok(ROSTER), event_crew_contacts: ok(PHONES),
      checkin_scopes: ok([{ work_date: T, scope_org: "L1", is_lead: false }, { work_date: T1, scope_org: "P", is_lead: leadScopes.includes(`${T1}|P`) }]),
      attendance_sheet: ok([{ offer_id: "a", time_in: "06:55", time_out: null }]),
      is_labor_coordinator: { data: null, error: null }, ...rpcOver },
  });
}
// is_labor_coordinator per org: the fake returns one fixture for every call, so coordinator tests pin it per scenario.
const asCoordinator = (yes) => ({ is_labor_coordinator: ok(yes) });

test("identity comes from the session, never the request: signed out -> 401; bad id -> 400", async () => {
  assert.deepEqual(await loadSnapshot(sb({ user: null }), EV, NOW), { ok: false, status: 401, reason: "signed out" });
  assert.equal((await loadSnapshot(sb(), "not-a-uuid", NOW)).status, 400);
  const s = sb({ role: "freelancer" }); await loadSnapshot(s, EV, NOW);
  assert.ok(s.calls.some((c) => c[0] === "offers" && c[1] === "eq" && c[2] === "freelancer_id" && c[3] === "u1"), "own calls filtered by the session user");
  assert.match(readFileSync("src/app/api/offline/snapshot/route.ts", "utf8"), /searchParams\.get\("event"\)/);
  assert.doesNotMatch(readFileSync("src/app/api/offline/snapshot/route.ts", "utf8") + readFileSync("src/lib/offline-server.ts", "utf8"), /searchParams\.get\("(user|role|org|lead)/);
});
test("event boundary: not visible -> 404; planner -> 403; every read is scoped to the requested show", async () => {
  assert.equal((await loadSnapshot(sb({ over: { events: ok(null) } }), EV, NOW)).status, 404);
  assert.equal((await loadSnapshot(sb({ role: "planner" }), EV, NOW)).status, 403);
  assert.equal((await loadSnapshot(sb({ role: null }), EV, NOW)).status, 403);
  const s = sb(); const r = await loadSnapshot(s, EV, NOW); assert.equal(r.snapshot.eventId, EV);
  for (const t of ["offers", "staffing_requests", "gear_sections", "gear_lines"]) assert.ok(s.calls.some((c) => c[0] === t && c[2] === "event_id" && c[3] === EV), t);
  for (const c of s.calls.filter((c) => c[0] === "rpc" && c[2]?.p_event)) assert.equal(c[2].p_event, EV);
});
test("any failed read fails the request (503), never a partial copy", async () => {
  for (const o of [{ rpcOver: { event_roster: bad } }, { rpcOver: { event_crew_contacts: bad, ...asCoordinator(true) } }, { over: { offers: bad } }, { rpcOver: { attendance_sheet: bad } }, { over: { gear_lines: bad } }, { rpcOver: { checkin_scopes: bad } }])
    assert.equal((await loadSnapshot(sb(o), EV, NOW)).status, 503, JSON.stringify(o));
});
test("crew (freelancer or in-house tech): own calls only", async () => {
  for (const o of [{ role: "freelancer" }, { role: "production", tech: true }]) {
    const r = await loadSnapshot(sb(o), EV, NOW);
    assert.equal(r.snapshot.myCalls.length, 1); assert.deepEqual(r.snapshot.roster, []); assert.deepEqual(r.snapshot.phones, []); assert.equal(r.snapshot.gear, null);
  }
});
test("cross-company isolation: a labor coordinator gets only their company's crew, spots and phones", async () => {
  const r = await loadSnapshot(sb({ role: "labor", kinds: [["L1", "labor"]], rpcOver: asCoordinator(true) }), EV, NOW);
  assert.deepEqual(r.snapshot.roster.map((x) => x.offer_id), ["a"]); assert.deepEqual(r.snapshot.phones.map((p) => p.offer_id), ["a"]);
  assert.deepEqual(r.snapshot.openPositions, [{ position: "A1", work_date: T, open: 2 }]);
  assert.doesNotMatch(JSON.stringify(r.snapshot), /Bo|L2|\+1 555 b/);
  const notCoord = await loadSnapshot(sb({ role: "labor", kinds: [["L1", "labor"]], rpcOver: asCoordinator(false) }), EV, NOW);
  assert.deepEqual(notCoord.snapshot.roster, [], "labor company member who isn't a coordinator: own calls only");
});
test("production office: whole roster for the two days, check-in state, gear; phones only as a lead, for that scope and date", async () => {
  const office = await loadSnapshot(sb({ rpcOver: asCoordinator(false) }), EV, NOW);
  assert.deepEqual(office.snapshot.roster.map((x) => x.offer_id), ["a", "b", "c"], "date boundary: the 29th and declined crew excluded");
  assert.equal(office.snapshot.roster[0].checked_in, true); assert.deepEqual(office.snapshot.phones, []);
  assert.deepEqual(office.snapshot.gear, [{ section: "Audio", qty: 3, status: "packed" }]);
  const lead = await loadSnapshot(sb({ leadScopes: [`${T1}|P`], rpcOver: asCoordinator(false) }), EV, NOW);
  assert.deepEqual(lead.snapshot.phones.map((p) => p.offer_id), ["c"]);
});
test("expiry uses the platform time zone (DST-safe): end of tomorrow + 12 h, capped at 48 h", async () => {
  assert.equal(endOfDay("2026-12-21"), Date.UTC(2026, 11, 22, 6) - 1);
  assert.equal(endOfDay("2026-07-01"), Date.UTC(2026, 6, 2, 5) - 1);
  const r = await loadSnapshot(sb(), EV, NOW);
  assert.equal(r.snapshot.expiresAt, Math.min(endOfDay(T1) + 12 * H, NOW + 48 * H));
});
test("revocation on reconnect: signed out -> wipe all; no longer on a show (or planner) -> wipe it; lookup error -> keep (retry)", async () => {
  assert.deepEqual(await offlineStatus(sb({ user: null }), [EV]), { status: 401, wipe: [EV] });
  assert.deepEqual(await offlineStatus(sb({ role: null }), [EV]), { status: 200, wipe: [EV], userId: "u1" });
  assert.deepEqual(await offlineStatus(sb({ role: "planner" }), [EV]), { status: 200, wipe: [EV], userId: "u1" });
  assert.deepEqual(await offlineStatus(sb({ role: "labor" }), [EV, "junk"]), { status: 200, wipe: ["junk"], userId: "u1" });
  assert.deepEqual(await offlineStatus(sb({ rpcOver: { event_role: bad } }), [EV]), { status: 503, wipe: [] });
});

// ---- Device store ----
const snap = (o = {}) => ({ v: 1, userId: "u1", eventId: EV, dates: [T, T1], generatedAt: NOW, expiresAt: NOW + 30 * H, phonesExpireAt: NOW + 24 * H,
  myCalls: [], roster: [], openPositions: [], gear: null, phones: [{ offer_id: "a", phone: "+1 555 a" }], ...o });
test("store: encrypted at rest with a non-extractable key; nothing readable in storage", async () => {
  const kv = memoryKV(), st = new OfflineStore(kv); await st.bindUser("u1"); await st.save(snap(), 1000);
  const raw = await st.raw(EV); assert.ok(raw.ct instanceof ArrayBuffer);
  assert.doesNotMatch(Buffer.from(raw.ct).toString("latin1"), /555|Summit|u1/);
  const key = kv.m.get("key"); assert.equal(key.extractable, false);
  await assert.rejects(globalThis.crypto.subtle.exportKey("raw", key));
});
test("store: account switching or sign-out wipes everything; saving another person's copy is refused", async () => {
  const kv = memoryKV(), st = new OfflineStore(kv); await st.bindUser("u1"); await st.save(snap(), 1000);
  await st.bindUser("u2"); assert.equal(await st.raw(EV), undefined); assert.equal(kv.m.has("key"), false, "key wiped too");
  await assert.rejects(st.save(snap(), 1000), /another account/);
  await st.bindUser(null); assert.equal(kv.m.size, 0);
  const st2 = new OfflineStore(memoryKV()); await st2.bindUser("u1"); await st2.save(snap(), 1000);
  assert.equal(await st2.load(EV, { userId: "u2", deviceNow: 2000 }), null, "load as someone else wipes");
});
test("store: phone numbers past 24 h are deleted from storage permanently, not just hidden", async () => {
  const kv = memoryKV(), st = new OfflineStore(kv); await st.bindUser("u1"); await st.save(snap(), 0);
  assert.equal((await st.load(EV, { userId: "u1", deviceNow: 1 * H })).snapshot.phones.length, 1);
  const before = (await st.raw(EV)).ct;
  const later = await st.load(EV, { userId: "u1", deviceNow: 25 * H }); assert.deepEqual(later.snapshot.phones, []);
  assert.notEqual((await st.raw(EV)).ct, before, "record rewritten");
  // Even with the clock wound back to before the limit, the phones are gone (they no longer exist in storage).
  const back = await st.load(EV, { userId: "u1", deviceNow: 2 * H }); assert.deepEqual(back.snapshot.phones, []);
});
test("store: expired copies are deleted; tampered records are deleted; sweep cleans everything", async () => {
  const kv = memoryKV(), st = new OfflineStore(kv); await st.bindUser("u1"); await st.save(snap(), 0);
  assert.equal(await st.load(EV, { userId: "u1", deviceNow: 31 * H }), null); assert.equal(await st.raw(EV), undefined);
  await st.save(snap(), 0); const r = await st.raw(EV); new Uint8Array(r.ct)[0] ^= 1;
  assert.equal(await st.load(EV, { userId: "u1", deviceNow: 1 }), null); assert.equal(await st.raw(EV), undefined);
  await st.save(snap(), 0); await st.save(snap({ eventId: "other" }), 0); await st.sweep({ userId: "u1", deviceNow: 40 * H });
  assert.deepEqual([...kv.m.keys()].filter((k) => k.startsWith("snap:")), []);
});
test("disabled by default: both the switch AND an enforced CSP are required; endpoints 404 otherwise", () => {
  const keep = { f: process.env.MAVS_FEATURES, c: process.env.MAVS_CSP };
  delete process.env.MAVS_FEATURES; delete process.env.MAVS_CSP; assert.equal(offlineEnabled(), false);
  process.env.MAVS_FEATURES = "offline_showday"; assert.equal(offlineEnabled(), false, "switch alone is not enough");
  process.env.MAVS_CSP = "report-only"; assert.equal(offlineEnabled(), false, "report-only is not enough");
  process.env.MAVS_CSP = "enforce"; assert.equal(offlineEnabled(), true);
  process.env.MAVS_FEATURES = keep.f ?? ""; process.env.MAVS_CSP = keep.c ?? "";
  for (const f of ["src/app/api/offline/snapshot/route.ts", "src/app/api/offline/status/route.ts"]) {
    const s = readFileSync(f, "utf8"); assert.match(s, /if \(!offlineEnabled\(\)\) return new Response\(null, \{ status: 404 \}\);/, f);
  }
  assert.match(readFileSync("src/app/api/offline/snapshot/route.ts", "utf8"), /"Cache-Control": "no-store, private"/);
});
test("per-user request cap (per instance)", () => {
  const l = createUserLimiter(2); assert.deepEqual([l("u", 0), l("u", 1), l("u", 2), l("v", 3), l("u", 60_000)], [true, true, false, true, true]);
});

// ---- Offline page shell, service worker, cleanup ----
import * as core from "../../public/offline/core.mjs";
import { usableSnapshot } from "../../src/lib/offline-snapshot.ts";
test("page core reads exactly what the app stores (same format), and cleans up the same way", async () => {
  const kv = memoryKV(), st = new OfflineStore(kv); await st.bindUser("u1"); await st.save(snap(), 0);
  const fresh = await core.readAll(kv, globalThis.crypto.subtle, { deviceNow: 1 * H });
  assert.equal(fresh.length, 1); assert.equal(fresh[0].snapshot.phones.length, 1);
  const later = await core.readAll(kv, globalThis.crypto.subtle, { deviceNow: 25 * H });
  assert.deepEqual(later[0].snapshot.phones, []);
  assert.deepEqual((await st.load(EV, { userId: "u1", deviceNow: 2 * H })).snapshot.phones, [], "phones gone from storage for both readers");
  assert.deepEqual(await core.readAll(kv, globalThis.crypto.subtle, { deviceNow: 31 * H }), []); assert.equal(await st.raw(EV), undefined, "expired copy deleted by the page");
  await st.save(snap(), 0); kv.m.delete("owner");
  assert.deepEqual(await core.readAll(kv, globalThis.crypto.subtle, { deviceNow: 1 }), [], "no bound account: nothing shown, copy deleted");
});
test("page core and app agree on every display decision (parity)", () => {
  const s = snap();
  for (const [deviceNow, dl, el] of [[1, 0, 0], [25 * H, 0, 0], [31 * H, 0, 0], [-1, 0, 0], [H, 0, 49 * H], [H, 0, 2 * H]]) {
    const a = usableSnapshot(s, { userId: "u1", deviceNow, downloadedAtDevice: dl, elapsedMs: el }), b = core.usable(s, { userId: "u1", deviceNow, downloadedAtDevice: dl, elapsedMs: el });
    assert.deepEqual(b, a, JSON.stringify([deviceNow, dl, el]));
  }
  assert.deepEqual(core.usable(s, { userId: "u2", deviceNow: 0, downloadedAtDevice: 0 }), usableSnapshot(s, { userId: "u2", deviceNow: 0, downloadedAtDevice: 0 }));
  assert.equal(core.SNAPSHOT_VERSION, 1);
});
test("service worker: scope /offline/ only, caches only the static shell, never API or data", () => {
  const sw = readFileSync("public/offline/sw.js", "utf8");
  assert.match(sw, /const SHELL = \["\/offline\/index\.html", "\/offline\/app\.mjs", "\/offline\/core\.mjs", "\/offline\/styles\.css"\];/);
  assert.match(sw, /!SHELL\.includes\(u\.pathname\)\) return;/); assert.doesNotMatch(sw, /\/api\//);
  assert.match(readFileSync("src/app/events/[id]/day/SaveOffline.tsx", "utf8"), /register\("\/offline\/sw\.js", \{ scope: "\/offline\/" \}\)/);
});
test("offline page: strict own policy, outside the nonce middleware, no HTML injection, wipes on sign-out/switch/off", () => {
  const cfg = readFileSync("next.config.ts", "utf8");
  assert.match(cfg, /source: "\/offline\/:path\*"/); assert.match(cfg, /default-src 'none'; script-src 'self'; style-src 'self'/);
  assert.match(readFileSync("src/proxy.ts", "utf8"), /brand\/\|offline\/\)\.\*\)/);
  const app = readFileSync("public/offline/app.mjs", "utf8") + readFileSync("public/offline/index.html", "utf8");
  assert.doesNotMatch(app, /innerHTML|insertAdjacentHTML|document\.write|<script>[^<]/);
  assert.match(app, /if \(r\.status === 401 \|\| r\.status === 404\) \{ await wipeAll\(kv\); return; \}/);
  assert.match(app, /if \(b\.userId && b\.userId !== \(await kv\.get\("owner"\)\)\) \{ await wipeAll\(kv\); return; \}/);
});
test("disabled by default end to end: layout purges devices when off; Save control only when on; status reports the account", () => {
  assert.match(readFileSync("src/app/layout.tsx", "utf8"), /<OfflineCleanup enabled=\{offlineEnabled\(\)\} \/>/);
  const c = readFileSync("src/app/OfflineCleanup.tsx", "utf8"); assert.match(c, /if \(!enabled\) \{ void purgeOfflineDevice\(\); return; \}/);
  assert.match(c, /if \(b\.userId && b\.userId !== owner\) \{ await purgeOfflineDevice\(\); return; \}/);
  assert.match(readFileSync("src/lib/offline-idb.ts", "utf8"), /indexedDB\.deleteDatabase\(OFFLINE_DB\)/);
  assert.match(readFileSync("src/app/events/[id]/day/page.tsx", "utf8"), /\{offlineEnabled\(\) && <SaveOffline eventId=\{id\} \/>\}/);
});
test("status tells the device which account is signed in (account-switch wipe)", async () => {
  assert.deepEqual(await offlineStatus(sb({ role: "labor" }), [EV]), { status: 200, wipe: [], userId: "u1" });
});
