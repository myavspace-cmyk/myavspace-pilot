import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");
const sql = read("docs/plans/migration-drafts/1-time-foundation.sql");
const rollback = read("docs/plans/migration-drafts/1-time-foundation.rollback-draft.sql");
const reapply = read("docs/plans/migration-drafts/1-time-foundation.reapply-draft.sql");
test("award locks brief first and confirms conflicts atomically", () => {
  const fn = sql.split("CREATE FUNCTION public.select_quote_request(")[1].split("end $function$;")[0];
  assert.ok(fn.indexOf("from public.briefs where id = bid for update") < fn.indexOf("from public.quote_requests where id = p_req for update"));
  assert.match(fn, /r\.brief_id is distinct from b\.id/);
  assert.match(fn, /p_confirm_zone_change is not true/);
  assert.match(fn, /pg_catalog\.pg_timezone_names/);
  assert.ok(fn.indexOf("update public.briefs set time_zone") < fn.indexOf("insert into public.events"));
  const action = read("src/app/requests/actions.ts").split("export async function selectQuote")[1].split("export async function saveListing")[0];
  assert.match(action, /select_quote_request/);
  assert.doesNotMatch(action, /set_brief_time_zone/);
});
test("setter is open-only and cannot replace a different zone", () => {
  const fn = sql.split("create or replace function public.set_brief_time_zone")[1].split("end $$;")[0];
  assert.match(fn, /b\.status is distinct from 'open'/);
  assert.match(fn, /if b\.time_zone = trim\(p_time_zone\) then return/);
  assert.match(fn, /Change it when you award/);
});
test("rollback and re-apply swap signatures and preserve retained data", () => {
  assert.match(rollback, /drop function public\.select_quote_request\(uuid, text, boolean\)/);
  assert.match(reapply, /missing, invalid or conflicting event mapping/);
  assert.match(reapply, /e\.time_zone is null/);
  assert.match(reapply, /select_quote_request\(p_req uuid, p_time_zone text default null/);
  assert.doesNotMatch(reapply, /drop column|cascade\s*;/i);
});
test("DST and helper protections remain in the draft", () => {
  assert.match(sql, /generate_series\(-104, 104\)/);
  assert.match(sql, /assert_local_time\(date, time, text\) from public, anon, authenticated/);
  assert.match(sql, /function public\.add_change_position/i);
  assert.match(sql, /p_hours is null or p_hours < 0\.5 or p_hours > 24/);
  assert.match(rollback, /where call_time is null/);
});
