// Source-level checks only. These do not execute SQL or prove runtime behavior.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(path, "utf8");
test("award UI detects the D5 column and only falls back for its absence", () => {
  const page = read("src/app/requests/page.tsx");
  const actions = read("src/app/requests/actions.ts");
  assert.match(page, /readBriefsWithOptionalZone\(readBriefs, featureOn/);
  assert.match(page, /zoneOn && !b\.time_zone && <ZonePicker/);
  assert.match(actions, /if \(zone\)/);
  assert.match(actions, /if \(!validZone\(zone\)\)/);
  assert.ok(actions.indexOf("set_brief_time_zone") < actions.indexOf("select_quote_request"));
});
test("TBD call display and form defaults tolerate null", () => {
  const page = read("src/app/events/[id]/page.tsx");
  assert.equal((page.match(/r\.call_time \? fmtTime\(r\.call_time\) : "TBD"/g) ?? []).length, 2);
  assert.match(page, /o\.call_time \?\? r\.call_time \?\? ""/);
});
test("draft SQL includes both creation paths and edit bounds", () => {
  const sql = read("docs/plans/migration-drafts/1-time-foundation.sql");
  assert.match(sql, /generate_series\(-104, 104\)/);
  assert.match(sql, /function public\.create_position_request/i);
  assert.equal((sql.match(/coalesce\(p_hours, 10\) < 0\.5/g) ?? []).length, 3);
  assert.match(sql, /p_hours is null or p_hours < 0\.5 or p_hours > 24/);
  assert.match(sql, /coalesce\(to_char\(p_call, 'FMHH12:MI AM'\), 'TBD'\)/);
});
test("rollback refuses null calls and retains data", () => {
  const sql = read("docs/plans/migration-drafts/1-time-foundation.rollback-draft.sql");
  assert.match(sql, /where call_time is null/);
  assert.match(sql, /raise exception 'Rollback refused/);
  assert.doesNotMatch(sql, /^alter table .*drop column/im);
  assert.doesNotMatch(sql, /^drop .*cascade/im);
});

test("SQL helpers are restricted and the change-order path is validated", () => {
  const sql = read("docs/plans/migration-drafts/1-time-foundation.sql");
  assert.match(sql, /assert_local_time\(date, time, text\) from public, anon, authenticated/);
  assert.match(sql, /function public\.add_change_position/i);
  assert.match(sql, /perform public\.assert_local_time\(p_date, p_call, e\.time_zone\)/);
});
