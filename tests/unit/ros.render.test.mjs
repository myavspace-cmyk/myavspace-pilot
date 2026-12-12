// Run of show (ships off): text parser, and the REAL RunOfShow section rendered with a fake client: hidden when the flag
// is off or its check fails, rooms and items for the selected day, editor only where ros_can_edit says so, load error.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRos, formatRos, rosError, parseRosCsv, parseCsv } from "../../src/lib/ros.ts";
import { fakeSupabase } from "./support/fake-supabase.mjs";

test("parser: times, overnight '+', DST second occurrence 'b', #type, @owner, // notes; errors per line", () => {
  const { items, errors } = parseRos("9:00-10:30 Opening keynote @A1 // lights half\n23:00-02:00+ Strike #strike\n01:30b Second pass #cue\n10:00-09:00 bad\n25:00 x\nfoo\n10:00 Title #nope");
  assert.deepEqual(items.map((i) => [i.starts, i.ends, i.ends_next_day, i.start_fold, i.kind, i.title, i.owner_position, i.notes]),
    [["09:00", "10:30", false, 0, "segment", "Opening keynote", "A1", "lights half"], ["23:00", "02:00", true, 0, "strike", "Strike", null, null], ["01:30", null, false, 1, "cue", "Second pass", null, null]]);
  assert.equal(errors.length, 4);
  assert.equal(formatRos(items), "09:00-10:30 Opening keynote @A1 // lights half\n23:00-02:00+ Strike #strike\n01:30b Second pass #cue");
  assert.equal(parseRos(Array(301).fill("09:00 x").join("\n")).errors[0], "Up to 300 items per room and day.");
  assert.match(rosError("ROS_CONFLICT: x"), /Someone changed/); assert.match(rosError("ROS_GAP: 2026-03-08 02:30:00 does not exist"), /doesn't exist/);
});

test("parser: fall-back intervals (end wall time earlier, second occurrence) accepted; round-trip stable", () => {
  let r = parseRos("01:30-01:10b Across the change\n01:30-01:30b Full overlap hour\n01:30b-01:10 Backwards");
  assert.deepEqual(r.items.map((i) => [i.starts, i.ends, i.start_fold, i.end_fold]), [["01:30", "01:10", 0, 1], ["01:30", "01:30", 0, 1]]);
  assert.equal(r.errors.length, 1, "second 1:30 to first 1:10 is before the start");
  const src = "09:00-10:30 Opening keynote @A1 // lights half\n23:00-02:00+ Strike #strike\n01:30b Second pass #cue\n01:30-01:10b Across #break";
  const a = parseRos(src).items, b = parseRos(formatRos(a)).items;
  assert.deepEqual(b, a); assert.equal(formatRos(b), src);
});

test("CSV: header optional, RFC 4180 quotes, types, next day, fall-back, per-row errors", () => {
  assert.deepEqual(parseCsv('a,"b, ""c""",d\r\n\n1,2,3\n'), [["a", 'b, "c"', "d"], ["1", "2", "3"]]);
  const r = parseRosCsv('start,end,title,type,owner,notes\n09:00,10:30,"Keynote, part 1",segment,A1,"House lights to half"\n23:00,02:00+,Strike,strike,,\n01:30,01:10b,Across the change,Load-in,,\n08:00,,Doors,doors,,\n10:00,09:00,Bad,,,\n9:00,10:00,,,,\n9:00,10:00,X,fireworks,,');
  assert.deepEqual(r.items.map((i) => [i.starts, i.ends, i.ends_next_day, i.end_fold, i.kind, i.title, i.owner_position, i.notes]), [
    ["09:00", "10:30", false, 0, "segment", "Keynote, part 1", "A1", "House lights to half"], ["23:00", "02:00", true, 0, "strike", "Strike", null, null],
    ["01:30", "01:10", false, 1, "load_in", "Across the change", null, null], ["08:00", null, false, 0, "doors", "Doors", null, null]]);
  assert.equal(r.errors.length, 3); assert.match(r.errors[0], /^Row 5: the end is before/); assert.match(r.errors[2], /unknown type "fireworks"/);
  assert.match(parseRosCsv("x".repeat(200_001)).errors[0], /too large/);
  assert.match(parseRosCsv(Array(301).fill("09:00,,x").join("\n")).errors[0], /300/);
});

let render, ROS, loadError = null;
try { ({ renderToStaticMarkup: render } = await import("react-dom/server")); ({ default: ROS } = await import("../../src/app/events/[id]/RunOfShow.tsx")); } catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;
const ok = (d) => ({ data: d, error: null }); const bad = { data: null, error: { message: "x" } };
const ROOMS = [{ id: "r1", name: "Ballroom A", floor: "Level 1", ros_version: 3 }, { id: "r2", name: "Breakout B", floor: null, ros_version: 0 }];
const ITEMS = [{ room_id: "r1", day: "2026-12-16", starts: "09:00:00", ends: "10:30:00", ends_next_day: false, start_fold: 0, end_fold: 0, kind: "segment", title: "Opening keynote", owner_position: "A1", notes: null, position: 0 },
  { room_id: "r1", day: "2026-12-16", starts: "23:00:00", ends: "02:00:00", ends_next_day: true, start_fold: 0, end_fold: 0, kind: "strike", title: "Strike", owner_position: null, notes: "Dock 4", position: 1 },
  { room_id: "r1", day: "2026-12-17", starts: "08:00:00", ends: null, ends_next_day: false, start_fold: 0, end_fold: 0, kind: "doors", title: "Doors", owner_position: null, notes: null, position: 0 }];
async function ros(rpc = {}, tables = {}, props = {}) {
  const sb = fakeSupabase({ tables: { event_rooms: ok(ROOMS), ros_items: ok(ITEMS), ...tables }, rpc: { feature_on: ok(true), ros_event_tz: ok("America/Chicago"), ros_can_edit: ok(true), ...rpc } });
  const el = await ROS({ sb, eventId: "e1", start: "2026-12-16", end: "2026-12-17", ...props });
  return el ? render(el) : "";
}
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
test("RunOfShow: hidden when the flag is off or its check fails", { skip }, async () => {
  assert.equal(await ros({ feature_on: ok(false) }), ""); assert.equal(await ros({ feature_on: bad }), "");
});
test("RunOfShow: rooms, selected day's items, overnight label, editor for editors", { skip }, async () => {
  const h = await ros(); const t = text(h);
  assert.equal((h.match(/data-testid="ros-room"/g) ?? []).length, 2); assert.match(t, /Opening keynote/); assert.match(t, /11:00 PM–2:00 AM \(next day\)/); assert.doesNotMatch(t, /Doors/, "other day hidden");
  assert.match(t, /Times in America\/Chicago/); assert.match(h, /name="version" value="3"/); assert.match(h, /data-testid="ros-add-room"/);
  const d2 = text(await ros({}, {}, { selDay: "2026-12-17" })); assert.match(d2, /Doors/);
});
test("RunOfShow: each room's day loads completely; a short load turns editing off for that room", { skip }, async () => {
  const h = await ros({}, { ros_items: { data: ITEMS, error: null, count: 999 } });
  assert.equal((h.match(/data-testid="ros-truncated"/g) ?? []).length, 2); assert.doesNotMatch(h, /data-testid="ros-editor"/);
  const ok2 = await ros(); assert.doesNotMatch(ok2, /ros-truncated/); assert.match(ok2, /data-testid="ros-editor"/);
  assert.equal((ok2.match(/data-testid="ros-item"/g) ?? []).length, 2, "one copy of each item for the selected day");
  assert.match(await ros({}, { event_rooms: { data: ROOMS, error: null, count: 150 } }), /data-testid="ros-more-rooms"/);
});
test("RunOfShow: managers get CSV import, print link and the manage panel (rooms, crew by room, sharing, time zone)", { skip }, async () => {
  const h = await ros({}, { staffing_requests: { data: [{ id: "q1", position: "A1", work_date: "2026-12-16", room_id: "r1", labor_org: "L1" }], error: null },
    events: { data: { planner_org: "P1" }, error: null }, ros_access: { data: [{ org_id: "P1", room_id: null, level: "viewer" }], error: null }, orgs: { data: [{ id: "P1", name: "Acme Planning" }, { id: "L1", name: "Lakeside" }], error: null } });
  for (const id of ["ros-csv", "ros-print", "ros-manage", "ros-assign", "ros-share", "ros-tz"]) assert.match(h, new RegExp(`data-testid="${id}"`), id);
  assert.match(text(h), /Acme Planning: can view · All rooms/); assert.match(h, /<option value="r1" selected="">Ballroom A<\/option>/);
  assert.match(h, /name="versions" value="\{&quot;r1&quot;:3,&quot;r2&quot;:0\}"/, "time zone change carries room versions");
  const viewer = await ros({ ros_can_edit: ok(false) }); assert.doesNotMatch(viewer, /ros-manage|ros-csv/); assert.match(viewer, /ros-print/);
});
test("RunOfShow: viewers get no editor or add-room form; load error shown", { skip }, async () => {
  const h = await ros({ ros_can_edit: ok(false) }); assert.doesNotMatch(h, /data-testid="(ros-editor|ros-add-room)"/); assert.match(h, /Opening keynote/);
  assert.match(text(await ros({}, { ros_items: bad })), /Couldn't load the run of show/);
});

let Sheet = null; try { ({ default: Sheet } = await import("../../src/app/events/[id]/run-of-show/page.tsx")); } catch (e) { if (process.env.CI) throw e; }
async function sheet(rpc = {}, tables = {}, day = "2026-12-16") {
  globalThis.__TEST_SESSION__ = { supabase: fakeSupabase({ tables: { events: ok({ name: "Summit", venue: "Hall", city: "Chicago" }), event_rooms: ok(ROOMS), ros_items: ok(ITEMS.filter((i) => i.day === day)), ...tables }, rpc: { feature_on: ok(true), ros_event_tz: ok("America/Chicago"), ...rpc } }) };
  try { return render(await Sheet({ params: Promise.resolve({ id: "00000000-0000-0000-0000-0000000000e1" }), searchParams: Promise.resolve({ day }) })); } catch (e) { return `THROWN ${e.message}`; }
}
test("Printable run of show: every visible room for the day; 404 when off; short load is stated", { skip: skip || (!Sheet && "not loaded") }, async () => {
  const h = await sheet(); assert.equal((h.match(/data-testid="ros-sheet-room"/g) ?? []).length, 2); assert.equal((h.match(/data-testid="ros-sheet-item"/g) ?? []).length, 4, "fixture returns the day's items for each room query");
  assert.match(h, /Times in America\/Chicago/);
  assert.match(await sheet({ feature_on: ok(false) }), /THROWN notFound/);
  assert.match(await sheet({}, {}, "bad-date"), /THROWN notFound/);
  assert.match(await sheet({}, { ros_items: { data: ITEMS.slice(0, 1), error: null, count: 50 } }), /Not every item for this room loaded/);
});
