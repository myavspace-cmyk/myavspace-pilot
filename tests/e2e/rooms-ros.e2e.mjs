// Rooms and run of show (migration 5, rooms-run-of-show.draft.sql), owner decisions 7718965236 and 7722109781 #5:
// planner-owned agenda, production technical items and cues, crew and labor companies by assigned room and department,
// configurable advance access, append-only history. Needs ROOMS_SCHEMA=1 (migration 5 in the isolated stack).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { as, must, skip as stackSkip, world, adminClient, RUN } from "./lib.mjs";

const skip = stackSkip || (process.env.ROOMS_SCHEMA !== "1" ? "rooms/ROS migration not in this stack (ROOMS_SCHEMA=1)" : false);
let W, A, C = {}, ev, roomA, roomB, keynote, rehearsal;
const hours = (h) => new Date(Date.now() + h * 3600e3).toISOString();
before(async () => { if (skip) return; W = await world(); A = await adminClient();
  for (const k of ["planner", "productionAdmin", "inhouseTech", "laborProvider", "freelancer", "freelancer2", "otherProduction"]) C[k] = await as(W.email[k]);
  ev = crypto.randomUUID();
  must(await A.from("events").insert({ id: ev, name: `E2E ROS ${RUN}`, venue: "Hall", city: "Chicago", start_date: hours(100).slice(0, 10), end_date: hours(100).slice(0, 10),
    planner_org: W.org.planner, production_org: W.org.production, time_zone: "America/Chicago", ros_access_hours: 48 }), "event");
  [roomA, roomB] = [crypto.randomUUID(), crypto.randomUUID()];
  must(await A.from("rooms").insert([{ id: roomA, event_id: ev, name: "Ballroom A" }, { id: roomB, event_id: ev, name: "Ballroom B" }]), "rooms");
  const pos = must(await A.from("av_positions").select("id, department_id").limit(2), "positions");
  const req = crypto.randomUUID();
  must(await A.from("staffing_requests").insert({ id: req, event_id: ev, position: "A1", position_id: pos[0].id, work_date: hours(100).slice(0, 10), call_time: "08:00", hours: 8, headcount: 1,
    labor_org: W.org.labor, status: "filled", room_id: roomA }), "position");
  must(await A.from("offers").insert({ request_id: req, event_id: ev, freelancer_id: C.freelancer.uid, status: "confirmed", sent_by: C.laborProvider.uid }), "booking");
  keynote = must(await C.planner.rpc("ros_item_save", { p_event: ev, p_id: null, p_version: null, p: { room_id: roomA, starts_at: hours(100), ends_at: hours(101), kind: "session", title: "Keynote" } }), "planner item");
  rehearsal = must(await C.productionAdmin.rpc("ros_item_save", { p_event: ev, p_id: null, p_version: null, p: { room_id: roomA, starts_at: hours(99), ends_at: hours(100), kind: "rehearsal", title: "Tech rehearsal" } }), "production item");
  must(await A.from("ros_cues").insert([{ item_id: keynote, event_id: ev, cue_no: "A1", dept: pos[0].department_id, action: "Mic 1 live" },
    { item_id: keynote, event_id: ev, cue_no: "X1", dept: pos[1].department_id, action: "Other department" }]), "cues");
});
const items = async (k) => (must(await C[k].from("ros_items").select("id").eq("event_id", ev), k) ?? []).length;
const cues = async (k) => must(await C[k].from("ros_cues").select("cue_no").eq("event_id", ev), k).map((c) => c.cue_no).sort();

test("ownership: each side edits only its own items; planners can't add technical items; stale versions refused", { skip }, async () => {
  assert.match((await C.planner.rpc("ros_item_save", { p_event: ev, p_id: null, p_version: null, p: { room_id: roomA, starts_at: hours(98), ends_at: hours(99), kind: "load_in", title: "x" } })).error?.message ?? "", /Ask production/);
  assert.match((await C.productionAdmin.rpc("ros_item_save", { p_event: ev, p_id: keynote, p_version: 1, p: { title: "x" } })).error?.message ?? "", /planner side/);
  assert.match((await C.planner.rpc("ros_item_save", { p_event: ev, p_id: rehearsal, p_version: 1, p: { title: "x" } })).error?.message ?? "", /production side/);
  must(await C.planner.rpc("ros_item_save", { p_event: ev, p_id: keynote, p_version: 1, p: { title: "Opening keynote" } }), "own edit");
  assert.match((await C.planner.rpc("ros_item_save", { p_event: ev, p_id: keynote, p_version: 1, p: { title: "y" } })).error?.message ?? "", /Changed by someone else/);
  for (const k of ["inhouseTech", "freelancer", "laborProvider", "otherProduction"])
    assert.ok((await C[k].rpc("ros_item_save", { p_event: ev, p_id: null, p_version: null, p: { room_id: roomA, starts_at: hours(98), ends_at: hours(99), kind: "session", title: "x" } })).error, k);
});
test("advance access closed (48 h, first item in ~99 h): crew and labor see nothing; planner sees items, never cues", { skip }, async () => {
  assert.equal(await items("freelancer"), 0); assert.equal(await items("laborProvider"), 0);
  assert.equal(await items("planner"), 2); assert.deepEqual(await cues("planner"), []);
  assert.deepEqual(await cues("productionAdmin"), ["A1", "X1"]);
});
test("advance access open: assigned crew see their department's cues; the labor company the departments it staffs; others nothing", { skip }, async () => {
  must(await C.productionAdmin.rpc("set_ros_access", { p_event: ev, p_room: null, p_hours: 120 }), "open window");
  assert.equal(await items("freelancer"), 2); assert.deepEqual(await cues("freelancer"), ["A1"]);
  assert.equal(await items("laborProvider"), 2); assert.deepEqual(await cues("laborProvider"), ["A1"]);
  assert.equal(await items("freelancer2"), 0); assert.equal(await items("otherProduction"), 0);
  must(await C.productionAdmin.rpc("set_ros_access", { p_event: ev, p_room: roomA, p_hours: 0 }), "room override");
  assert.equal(await items("freelancer"), 0);
  assert.ok((await C.planner.rpc("set_ros_access", { p_event: ev, p_room: null, p_hours: 720 })).error, "only production admins");
});
test("history: every change recorded; no user can change it", { skip }, async () => {
  const h = must(await C.productionAdmin.from("ros_history").select("action, ref_id").eq("event_id", ev), "history");
  assert.ok(h.filter((x) => x.ref_id === keynote).length >= 2, "insert + update of the keynote");
  await C.productionAdmin.from("ros_history").delete().eq("event_id", ev);
  assert.equal(must(await A.from("ros_history").select("id").eq("event_id", ev), "after").length, h.length);
});
