// Room details, first slice (src/lib/rooms.ts): read-only grouping of crew positions by room. Pure; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { roomSummary, roomNames } from "../../src/lib/rooms.ts";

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

test("crew time window per room and day: first call to last wrap, including an overnight wrap", () => {
  const s = roomSummary({ role: "production", offers: [], reqs: [
    R("a", "Hall", { call_time: "07:00:00", hours: 10 }), R("b", "Hall", { call_time: "05:30:00", hours: 4 }),
    R("c", "Hall", { work_date: "2026-12-21", call_time: "18:00:00", hours: 8 })] });
  assert.deepEqual(s.rooms[0].windows, [{ date: "2026-12-20", firstCall: "05:30", lastWrap: "17:00", overnight: false },
    { date: "2026-12-21", firstCall: "18:00", lastWrap: "02:00", overnight: true }]);
});
test("probable duplicate rooms are flagged (punctuation/spacing), distinct rooms are not", () => {
  const s = roomSummary({ role: "production", offers: [], reqs: [R("a", "Ballroom-A"), R("b", "Ballroom A"), R("c", "Ballroom B"), R("d", "ballroom a")] });
  assert.deepEqual(s.similar, [["Ballroom A", "Ballroom-A"]]);
  assert.deepEqual(roomSummary({ role: "production", offers: [], reqs: [R("a", "Hall 1"), R("b", "Hall 2")] }).similar, []);
});
test("room-name suggestions: distinct, trimmed, first spelling kept, sorted", () => {
  assert.deepEqual(roomNames([{ room: " Ballroom  A" }, { room: "ballroom a" }, { room: null }, { room: "Breakout 2" }, { room: "" }]), ["Ballroom A", "Breakout 2"]);
});
test("suggestions and crew room display only with room_details; crew queries read the position's room", () => {
  const page = readFileSync("src/app/events/[id]/page.tsx", "utf8");
  assert.match(page, /\{featureOn\("room_details"\) && <datalist id="show-rooms"/);
  assert.match(page, /list="show-rooms" data-testid="ep-room"/); assert.match(readFileSync("src/app/events/[id]/PositionRequestForm.tsx", "utf8"), /list="show-rooms"/);
  const home = readFileSync("src/app/FreelancerHome.tsx", "utf8"), sched = readFileSync("src/app/schedule/page.tsx", "utf8");
  for (const s of [home, sched]) assert.match(s, /staffing_requests\(position, work_date, call_time, hours, room\)/);
  assert.match(home, /const roomsOn = featureOn\("room_details"\);/); assert.match(home, /roomsOn && r\.room \? `Room: \$\{r\.room\}`/);
  assert.match(sched, /room: featureOn\("room_details"\) \? r\.staffing_requests!\.room \?\? null : null/);
});
