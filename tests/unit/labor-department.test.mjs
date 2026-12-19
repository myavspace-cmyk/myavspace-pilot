// Consistent crew-pay privacy across company kinds (migration 0b): labor companies get the same labor-department
// control as production companies. Wiring check only; the database enforces it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("team page: labor-company admins can move non-admin staff in or out of the labor department", () => {
  const p = readFileSync("src/app/team/page.tsx", "utf8");
  const i = p.indexOf('m.orgs.kind === "labor" && x.role !== "admin"');
  assert.ok(i > 0, "labor branch present, never for admins");
  const block = p.slice(i, p.indexOf('m.orgs.kind === "production" && <>', i));
  assert.match(block, /action=\{setDepartment\}/);
  assert.match(block, /<option value="labor">/);
  assert.match(block, /<option value="">/);
  assert.doesNotMatch(block, /warehouse/, "warehouse stays production-only");
});
test("migration 0b: one rule for both kinds; booking permissions untouched; no rollback block", () => {
  const s = readFileSync("docs/plans/crew-compensation-privacy.migration-draft.sql", "utf8");
  assert.match(s, /sees_crew_pay[\s\S]*select public\.is_labor_coordinator\(p_org\)/);
  assert.match(s, /sees_roster_notes[\s\S]*select public\.is_labor_coordinator\(p_org\)/);
  assert.doesNotMatch(s, /update\s+public\.memberships\s+(?:(?:as\s+)?\w+\s+)?set\s+department\s*=\s*'labor'/i, "no automatic labor backfill");
  assert.doesNotMatch(s, /membership_labor_default/i, "no default labor trigger");
  assert.match(
    s,
    /o\.kind = 'labor' and m\.role <> 'admin' and m\.department is not null\)\s+then\s+raise exception 'PREFLIGHT: review existing labor designations before proceeding'/i,
    "refuses unreviewed labor designations",
  );
  assert.doesNotMatch(s, /create or replace function public\.handles_crew/, "booking rule not changed");
  assert.doesNotMatch(s, /ROLLBACK/i);
});
