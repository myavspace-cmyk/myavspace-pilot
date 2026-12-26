import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AE_PERMISSIONS, validAePermissions } from "../../src/lib/account-executive.ts";

const sql = readFileSync("supabase/migrations/20261225001000_account_executives.sql", "utf8");
test("permissions are explicit and require account viewing", () => {
  assert.deepEqual(Object.keys(AE_PERMISSIONS), ["view_accounts", "notes", "followups", "onboarding", "pipeline", "outreach", "quotes", "commissions"]);
  assert.equal(validAePermissions([]), true);
  assert.equal(validAePermissions(["view_accounts", "notes"]), true);
  assert.equal(validAePermissions(["notes"]), false);
  assert.equal(validAePermissions(["view_accounts", "billing"]), false);
  assert.equal(validAePermissions(["view_accounts", "view_accounts"]), false);
});
test("database restricts grants to fresh super admins and denies direct table access", () => {
  assert.equal((sql.match(/perform public\.admin_require_super\(true\)/g) ?? []).length, 2);
  for (const table of ["ae_staff", "ae_assignments", "ae_activity"]) {
    assert.match(sql, new RegExp("alter table public\\." + table + " enable row level security"));
  }
  assert.match(sql, /revoke all on public\.ae_staff, public\.ae_assignments, public\.ae_activity from public, anon, authenticated/);
  assert.match(sql, /revoke all on function public\.ae_eligible/);
});
test("account reads and writes check live staff eligibility, permission and assignment", () => {
  assert.match(sql, /public\.ae_eligible\(auth\.uid\(\)\)/);
  assert.match(sql, /a\.staff_id=auth\.uid\(\) and a\.assigned and public\.ae_client/);
  assert.match(sql, /not public\.ae_can\(p_field\)/);
  assert.match(sql, /staff_id=auth\.uid\(\) and client_id=p_client and assigned for update/);
  assert.match(sql, /update public\.ae_assignments set assigned=false/);
  assert.match(sql, /insert into public\.ae_activity/);
});
