// Room details, first slice (src/lib/rooms.ts): read-only grouping of crew positions by room. Pure; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { roomSummary } from "../../src/lib/rooms.ts";

const R = (id, room, o = {}) => ({ id, position: "A1", work_date: "2026-12-20", call_time: "07:00:00", hours: 10, headcount: 1, status: "routed", room, ...o });
const C = (request_id, location = null, status = "confirmed") => ({ request_id, status, location });

test("groups by room, case- and space-insensitive; first spelling shown; sorted by name", () => {
  const s = roomSummary({ role: "production", reqs: [R("a", " Ballroom  A"), R("b", "ballroom a"), R("c", "Breakout 2")], offers: [] });
  assert.deepEqual(s.rooms.map((r) => [r.name, r.need]), [["Ballroom A", 2], ["Breakout 2", 1]]);
});
test("crew readiness per room counts confirmed bookings (cancellations don't count; never above headcount)", () => {
  const s = roomSummary({ role: "production", reqs: [R("a", "Hall", { headcount: 2 })], offers: [C("a"), C("a"), C("a"), C("a", null, "unavailable")] });
  assert.equal(s.rooms[0].have, 2); assert.equal(s.rooms[0].ready, true);
  assert.equal(roomSummary({ role: "production", reqs: [R("a", "Hall", { headcount: 2 })], offers: [C("a", null, "unavailable")] }).rooms[0].ready, false);
});
test("planners see positions filled, never booking-based counts; unit says so", () => {
  const s = roomSummary({ role: "planner", reqs: [R("a", "Hall", { status: "filled", headcount: 2 }), R("b", "Hall")], offers: [C("b")] });
  assert.deepEqual([s.rooms[0].have, s.rooms[0].need, s.unit], [2, 3, "positions"]);
});
test("positions without a room are counted, not dropped; zero-headcount positions ignored", () => {
  const s = roomSummary({ role: "labor", reqs: [R("a", null, { headcount: 3 }), R("b", "  "), R("z", "Ghost", { headcount: 0 })], offers: [] });
  assert.deepEqual([s.rooms.length, s.unassigned], [0, 4]);
});
test("call locations of confirmed crew are listed per room (deduplicated, case-insensitive)", () => {
  const s = roomSummary({ role: "production", reqs: [R("a", "Hall"), R("b", "Hall", { work_date: "2026-12-21" })], offers: [C("a", "Dock 3"), C("b", "dock 3 "), C("b", "Green room")] });
  assert.deepEqual(s.rooms[0].callLocations, ["Dock 3", "Green room"], "case-insensitive; first spelling kept");
  assert.deepEqual(s.rooms[0].dates, ["2026-12-20", "2026-12-21"]);
});
test("page: read-only, ships disabled, planners get no bookings, failures shown", () => {
  const page = readFileSync("src/app/events/[id]/page.tsx", "utf8");
  assert.match(page, /const roomsRole = featureOn\("room_details"\) \? engineRole : null;/);
  assert.match(page, /offers: roomsRole === "planner" \? \[\] :/);
  assert.match(page, /const roomsError = !!\(reqs\.error \|\| \(roomsRole !== "planner" && offers\.error\)\);/);
  assert.doesNotMatch(readFileSync("src/lib/rooms.ts", "utf8"), /\.(insert|update|upsert|delete|rpc)\(/);
});
