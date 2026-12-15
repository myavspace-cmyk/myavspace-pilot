// Offline show-day snapshot rules (src/lib/offline-snapshot.ts), phase 1 read-only. Pure; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSnapshot, usableSnapshot, phoneScope, LIMITS, SNAPSHOT_VERSION } from "../../src/lib/offline-snapshot.ts";
import { featureOn } from "../../src/lib/flags.ts";

const H = 3_600_000, NOW = Date.UTC(2026, 11, 20, 12), DAY_END = Date.UTC(2026, 11, 22, 6); // end of tomorrow (platform tz)
const D = ["2026-12-20", "2026-12-21"];
const V = (kind, o = {}) => ({ userId: "u1", kind, leads: [], coordinatorOf: [], seesGear: false, ...o });
const call = (o = {}) => ({ offer_id: "o1", event_name: "Summit", venue: "Lakeside", work_date: D[0], call_time: "07:00:00", hours: 10, position: "A1",
  location: "Hall A", room: "Ballroom A", change_pending: false, production_contact: "Northstar desk", pay_rate: 55, notes: "secret", ...o });
const row = (id, team, o = {}) => ({ offer_id: id, crew_name: `Crew ${id}`, position: "A1", work_date: D[0], call_time: "07:00:00", room: null, team_org: team,
  checked_in: false, checked_out: false, pay_rate: 55, email: "x@y.z", ...o });
const ROSTER = [row("a", "L1"), row("b", "L1"), row("c", "L2"), row("d", "P"), row("e", "L1", { work_date: "2026-12-25" })];
const PHONES = ROSTER.map((r) => ({ offer_id: r.offer_id, phone: `+1 555 000 ${r.offer_id}` }));
const input = (viewer, o = {}) => ({ viewer, eventId: "E", dates: D, serverNow: NOW, lastShowDayEnd: DAY_END, myCalls: [call(), call({ offer_id: "o9", work_date: "2027-01-01" })],
  roster: ROSTER, openPositions: [{ position: "V1", work_date: D[1], open: 2, labor_org: "L1", budget: 900 }, { position: "S", work_date: D[0], open: 1, labor_org: "L2" }, { position: "A2", work_date: D[0], open: 1, labor_org: null }], gear: [{ section: "Audio", qty: 4, status: "packed", cost: 1 }], phones: PHONES, ...o });

test("ships disabled: offline_showday is off unless MAVS_FEATURES lists it", () => {
  delete process.env.MAVS_FEATURES; assert.equal(featureOn("offline_showday"), false);
});
test("crew: only their own calls for today and tomorrow; no roster, open positions, gear or phones; never pay or notes", () => {
  const s = buildSnapshot(input(V("crew")));
  assert.equal(s.myCalls.length, 1); assert.deepEqual(s.roster, []); assert.deepEqual(s.openPositions, []); assert.equal(s.gear, null); assert.deepEqual(s.phones, []);
  assert.equal(s.phonesExpireAt, null);
  assert.doesNotMatch(JSON.stringify(s), /pay_rate|secret|budget|cost|email/);
});
test("labor coordinator: only their companies' crew on these days, and phones for exactly that crew", () => {
  const s = buildSnapshot(input(V("labor_coordinator", { coordinatorOf: ["L1"] })));
  assert.deepEqual(s.roster.map((r) => r.offer_id), ["a", "b"]); assert.deepEqual(s.phones.map((p) => p.offer_id), ["a", "b"]);
  assert.ok(!("team_org" in s.roster[0])); assert.doesNotMatch(JSON.stringify(s), /pay_rate|email|L2/);
});
test("production office: full roster for these days; phones only for a lead's scope; none for office staff who aren't leads or coordinators", () => {
  const office = buildSnapshot(input(V("production_office")));
  assert.deepEqual(office.roster.map((r) => r.offer_id), ["a", "b", "c", "d"]); assert.deepEqual(office.phones, [], "no phones without coordinator or lead role");
  const lead = buildSnapshot(input(V("production_office", { leads: [`${D[0]}|P`] })));
  assert.deepEqual(lead.phones.map((p) => p.offer_id), ["d"], "lead of the in-house scope on that date only");
  const inhouseCoord = buildSnapshot(input(V("production_office", { coordinatorOf: ["P"] })));
  assert.deepEqual(inhouseCoord.phones.map((p) => p.offer_id), ["d"]);
});
test("lead scope is per date: leading a scope tomorrow doesn't give today's phones", () => {
  assert.deepEqual([...phoneScope(V("production_office", { leads: [`${D[1]}|L1`] }), ROSTER, D)], []);
});
test("gear only for production office with gear access", () => {
  assert.equal(buildSnapshot(input(V("production_office"))).gear, null);
  assert.deepEqual(buildSnapshot(input(V("production_office", { seesGear: true }))).gear, [{ section: "Audio", qty: 4, status: "packed" }]);
  assert.equal(buildSnapshot(input(V("labor_coordinator", { seesGear: true, coordinatorOf: ["L1"] }))).gear, null);
});
test("expiry: 12 h after the show day, capped at 48 h after download; phones at most 24 h (approved decisions)", () => {
  assert.deepEqual(LIMITS, { afterShowDayMs: 12 * H, maxAgeMs: 48 * H, phonesMaxAgeMs: 24 * H });
  const s = buildSnapshot(input(V("labor_coordinator", { coordinatorOf: ["L1"] })));
  assert.equal(s.expiresAt, Math.min(DAY_END + 12 * H, NOW + 48 * H)); assert.equal(s.phonesExpireAt, NOW + 24 * H);
  const early = buildSnapshot(input(V("labor_coordinator", { coordinatorOf: ["L1"] }), { serverNow: DAY_END - 2 * H }));
  assert.equal(early.phonesExpireAt, early.expiresAt, "phones never outlive the snapshot");
  const far = buildSnapshot(input(V("crew"), { lastShowDayEnd: NOW + 30 * 24 * H }));
  assert.equal(far.expiresAt, NOW + 48 * H, "48 h cap");
});
test("showing a stored copy: same user only; expired copies never shown; phones removed after 24 h; clock rollback treated as expired", () => {
  const s = buildSnapshot(input(V("labor_coordinator", { coordinatorOf: ["L1"] })));
  const at = (ms, o = {}) => usableSnapshot(s, { userId: "u1", downloadedAtDevice: 1_000, deviceNow: 1_000 + ms, ...o });
  assert.equal(at(1 * H).show, true); assert.equal(at(1 * H).snapshot.phones.length, 2);
  const later = at(25 * H); assert.equal(later.show, true); assert.equal(later.phonesRemoved, true); assert.deepEqual(later.snapshot.phones, []);
  assert.deepEqual(at(s.expiresAt - NOW), { show: false, reason: "expired" });
  assert.deepEqual(usableSnapshot(s, { userId: "u2", downloadedAtDevice: 0, deviceNow: 0 }), { show: false, reason: "other-user" });
  assert.deepEqual(at(-5 * H), { show: false, reason: "expired" }, "device clock moved back");
  assert.equal(at(1 * H, { elapsedMs: 49 * H }).show, false, "monotonic elapsed time wins over a slowed clock");
  assert.deepEqual(usableSnapshot({ ...s, v: SNAPSHOT_VERSION + 1 }, { userId: "u1", downloadedAtDevice: 0, deviceNow: 0 }), { show: false, reason: "version" });
});
test("phone numbers: blank ones dropped, trimmed, length-capped", () => {
  const s = buildSnapshot(input(V("labor_coordinator", { coordinatorOf: ["L1"] }), { phones: [{ offer_id: "a", phone: "  +1 555 1234  " }, { offer_id: "b", phone: " " }, { offer_id: "a", phone: null }] }));
  assert.deepEqual(s.phones, [{ offer_id: "a", phone: "+1 555 1234" }]);
});
test("rules are pure: no fetches, storage or database calls", () => {
  assert.doesNotMatch(readFileSync("src/lib/offline-snapshot.ts", "utf8"), /fetch\(|indexedDB|localStorage|\.rpc\(|\.from\(|supabase/);
});

test("cross-company isolation: a coordinator sees only open positions routed to their companies; office sees all", () => {
  assert.deepEqual(buildSnapshot(input(V("labor_coordinator", { coordinatorOf: ["L1"] }))).openPositions.map((p) => p.position), ["V1"]);
  assert.deepEqual(buildSnapshot(input(V("production_office"))).openPositions.map((p) => p.position), ["V1", "S", "A2"]);
  assert.doesNotMatch(JSON.stringify(buildSnapshot(input(V("labor_coordinator", { coordinatorOf: ["L2"] })))), /Crew a|Crew b|"V1"/);
});
