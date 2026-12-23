import { test } from "node:test";
import assert from "node:assert/strict";
import { deskRows } from "../../src/lib/labor-home.ts";
import { staffingGaps } from "../../src/lib/production-home.ts";
const rows = ["b", "a", "c"].map((id, i) => ({
  id, event_id: "e", position: id, work_date: "2026-12-14",
  call_time: [null, "00:00:00", "12:00:00"][i], headcount: 1,
  status: "routed", labor_org: "L", events: null,
}));
test("crew desk and production gaps sort TBD after timed calls", () => {
  assert.deepEqual(deskRows(rows, [], "L", "2026-12-12").map(x => x.id), ["a", "c", "b"]);
  assert.deepEqual(staffingGaps(rows, [], "2026-12-12").map(x => x.id), ["a", "c", "b"]);
});
