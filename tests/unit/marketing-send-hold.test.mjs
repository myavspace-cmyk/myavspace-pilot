import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const MIG = "supabase/migrations/20261231030000_marketing_send_hold.sql";
const RB = "supabase/rollback/20261231030000_marketing_send_hold_rollback.sql";
const sql = readFileSync(MIG, "utf8");

test("hold applies to Marketing types only, not to tests, and is checked with the footer's own address", () => {
  const claim = sql.slice(sql.indexOf("create or replace function public.email_claim("), sql.indexOf("-- ---------- admin overview"));
  assert.match(claim, /addr := coalesce\(trim\(s ->> 'mailing_address'\), ''\) <> '';/);
  assert.equal((claim.match(/category = 'announcement'/g) ?? []).length, 2, "bulk hold and per-row guard");
  assert.equal((claim.match(/not coalesce\(\(\w\.vars ->> 'is_test'\)::boolean, false\)/g) ?? []).length, 2);
  assert.match(claim, /expires_at < now\(\) and skip_reason is distinct from public\.email_hold_reason\(\)/);
  assert.match(claim, /security_alert\('marketing_email_held'/);
  // Consent and P1 checks are untouched and still come first.
  assert.ok(claim.indexOf("public.email_allowed(r.user_id, t.category)") < claim.indexOf("Same rule for a row that became due"));
  assert.match(claim, /coalesce\(p_caps, '\{\}'\) @> array\['marketing_design_v1'\]/);
});

test("resume and don't-send need a fresh sign-in, the typed count, and (to resume) the address", () => {
  for (const fn of ["admin_email_resume_held", "admin_email_discard_held"]) {
    const body = sql.slice(sql.indexOf(`create function public.${fn}(`)); const end = body.indexOf("end $$;");
    const b = body.slice(0, end);
    assert.match(b, /admin_require_fresh\('communications'\)/, fn);
    assert.match(b, /p_confirm is distinct from n/, fn);
    assert.match(b, /admin_audit_write\(/, fn);
  }
  const resume = sql.slice(sql.indexOf("create function public.admin_email_resume_held("));
  assert.ok(resume.indexOf("Add the mailing address in Admin → Settings first.") < resume.indexOf("update public.email_outbox"));
});

test("no table or data changes when the migration runs; rollback refuses while emails are held", () => {
  const top = sql.replace(/--.*$/gm, "").replace(/\$\$[\s\S]*?\$\$/g, "$$$$");
  assert.deepEqual([...top.matchAll(/\b(?:alter|create)\s+table\s+(\S+)/gi)].map((m) => m[1]), ["public.rollback_marketing_send_hold", "public.rollback_marketing_send_hold"]);
  assert.deepEqual([...top.matchAll(/\b(?:insert\s+into|update|delete\s+from|truncate)\s+(\S+)/gi)].map((m) => m[1]), ["public.rollback_marketing_send_hold"]);
  assert.match(sql, /grant execute on function public\.email_claim\(integer,text\[\]\) to service_role;/);
  const rb = readFileSync(RB, "utf8");
  assert.ok(rb.indexOf("Marketing emails are still held") < rb.indexOf("execute d"));
  assert.ok(existsSync("tests/db/marketing-send-hold/run.sh"));
  assert.match(readFileSync(".github/workflows/ci.yml", "utf8"), /bash tests\/db\/marketing-send-hold\/run\.sh/);
});

test("Admin → Email shows held emails with resume and don't-send", () => {
  const page = readFileSync("src/app/admin/email/page.tsx", "utf8"), act = readFileSync("src/app/admin/email/actions.ts", "utf8");
  for (const id of ["email-held", "held-confirm", "held-resume", "held-discard"]) assert.ok(page.includes(`data-testid="${id}"`), id);
  assert.match(page, /\{!d\.mailing_address_set \? /, "resume only offered once the address is set");
  assert.match(act, /rpc\("admin_email_resume_held", \{ p_confirm:/);
  assert.match(act, /rpc\("admin_email_discard_held", \{ p_confirm:/);
});
