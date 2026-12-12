// Run of show (ships off): text parser, and the REAL RunOfShow section rendered with a fake client: hidden when the flag
// is off or its check fails, rooms and items for the selected day, editor only where ros_can_edit says so, load error.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRos, formatRos, rosError } from "../../src/lib/ros.ts";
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
test("RunOfShow: viewers get no editor or add-room form; load error shown", { skip }, async () => {
  const h = await ros({ ros_can_edit: ok(false) }); assert.doesNotMatch(h, /data-testid="(ros-editor|ros-add-room)"/); assert.match(h, /Opening keynote/);
  assert.match(text(await ros({}, { ros_items: bad })), /Couldn't load the run of show/);
});
