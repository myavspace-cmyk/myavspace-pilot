import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(path, "utf8");
const old = read("supabase/migrations/20261225001000_account_executives.sql");
const next = read("supabase/migrations/20261226001000_ae_super_admin_self_access.sql");
const page = read("src/app/admin/account-executives/page.tsx");

test("self access retains the existing Super Admin and eligibility checks", () => {
  const original = old.slice(old.indexOf("create function public.ae_set_staff("), old.indexOf("create function public.ae_assign(")).trim();
  const expected = original.replace("create function", "create or replace function")
    .replace("if p_user = auth.uid() or not public.ae_eligible(p_user) then raise exception 'Choose an approved internal staff member other than yourself'; end if;",
      "if not public.ae_eligible(p_user) then raise exception 'Choose an approved internal staff member'; end if;");
  assert.ok(next.trimEnd().endsWith(expected));
  assert.match(next, /perform public\.admin_require_super\(true\)/);
  assert.match(next, /perform public\.admin_audit_write/);
});
test("picker includes eligible self and labels it", () => {
  assert.match(page, /d\.staff\.map\(p =>/);
  assert.match(page, /p\.id === s\.user\.id \? " · Myself"/);
  assert.doesNotMatch(page, /d\.staff\.filter\(p => p\.id !== s\.user\.id\)/);
});
