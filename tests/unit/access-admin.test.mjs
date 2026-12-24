// Finance and payroll access administration (ships disabled: access_admin). Pure rules plus wiring checks; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ACCESS, validateChange, grantable, isMissingDb, REASON_MAX } from "../../src/lib/access-admin.ts";

const ME = "00000000-0000-4000-8000-000000000001", TECH = "00000000-0000-4000-8000-000000000002";
const D = "a0000000-0000-4000-8000-00000000000d", E = "a0000000-0000-4000-8000-00000000000e", B = "a0000000-0000-4000-8000-00000000000b";
const admins = [{ org_id: D, kind: "production" }, { org_id: B, kind: "labor" }];
const ok = (o) => ({ kind: "finance", org: D, user: TECH, on: true, reason: "Runs month-end", ...o });

test("a valid grant or revoke passes", () => {
  assert.equal(validateChange(ok(), ME, admins), null);
  assert.equal(validateChange(ok({ kind: "payroll", on: false }), ME, admins), null);
});
test("self-grant, other companies, missing reasons and bad input are refused", () => {
  assert.match(validateChange(ok({ user: ME }), ME, admins), /own access/);
  assert.match(validateChange(ok({ org: E }), ME, admins), /company admin/);              // not my company
  assert.match(validateChange(ok({ org: E }), ME, []), /company admin/);                   // not an admin anywhere
  assert.match(validateChange(ok({ reason: "   " }), ME, admins), /reason/);
  assert.match(validateChange(ok({ reason: "x".repeat(REASON_MAX + 1) }), ME, admins), /under/);
  assert.match(validateChange(ok({ kind: "admin" }), ME, admins), /Unknown/);
  assert.match(validateChange(ok({ user: "x' or 1=1" }), ME, admins), /Pick a person/);
  assert.match(validateChange(ok({ org: B }), ME, admins), /doesn't apply/);              // labor company: no finance
  assert.equal(validateChange(ok({ org: B, kind: "payroll" }), ME, admins), null);          // same pay rule in labor companies
});
test("grants are offered only where they change something", () => {
  assert.equal(grantable("finance", { role: "admin", department: null }), false);
  assert.equal(grantable("finance", { role: "member", department: null }), true);
  assert.equal(grantable("payroll", { role: "member", department: "labor" }), false);       // coordinators already see pay
  assert.equal(grantable("payroll", { role: "member", department: "warehouse" }), true);
});
test("a missing database function or table is recognized (fail closed, no controls)", () => {
  for (const code of ["PGRST202", "PGRST205", "42P01", "42883"]) assert.equal(isMissingDb({ code }), true);
  assert.equal(isMissingDb({ code: "42501" }), false);
  assert.equal(isMissingDb(null), false);
});
test("each kind points at its own function, grants table and log (payroll kept separate from finance)", () => {
  assert.deepEqual([ACCESS.finance.rpc, ACCESS.finance.grants, ACCESS.finance.log], ["set_finance_access", "finance_access_grants", "finance_access_log"]);
  assert.deepEqual([ACCESS.payroll.rpc, ACCESS.payroll.grants, ACCESS.payroll.log], ["set_payroll_access", "payroll_access_grants", "payroll_access_log"]);
});
test("wiring: switched off by default; page and action check the switch; writes only through the reviewed functions", () => {
  const page = readFileSync("src/app/team/access/page.tsx", "utf8"), act = readFileSync("src/app/team/access/actions.ts", "utf8");
  const team = readFileSync("src/app/team/page.tsx", "utf8");
  assert.match(page, /if \(!featureOn\("access_admin"\)\) notFound\(\);/);
  assert.match(act, /if \(!featureOn\("access_admin"\)\) redirect/);
  assert.match(team, /featureOn\("access_admin"\) &&/);
  assert.ok(act.indexOf("validateChange(") < act.indexOf(".rpc("), "validate before calling the database");
  assert.doesNotMatch(act + page, /\.(insert|update|delete|upsert)\(/, "no direct table writes");
  assert.match(page, /x\.user_id !== s\.user\.id/, "own row never offered");
  assert.match(page, /m\.role === "admin" && KINDS\.some/, "only companies you administer");
  assert.match(page, /KINDS\.filter\(\(k\) => ACCESS\[k\]\.orgKinds\.includes\(m\.orgs\.kind\)\)/, "only kinds that apply to each company");
  delete process.env.MAVS_FEATURES;
  return import("../../src/lib/flags.ts").then(({ featureOn }) => assert.equal(featureOn("access_admin"), false));
});
