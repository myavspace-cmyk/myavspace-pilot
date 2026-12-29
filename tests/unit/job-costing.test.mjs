// Job costing phase 1: pay math, offline queue rules, and static checks of the migration, endpoints and pages.
// Behaviour against a database is covered by tests/db/job-costing/run.sh (local throwaway PostgreSQL, 58 checks).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { payFor, ruleProblem, flagLines, marginBand, isUuid } from "../../src/lib/job-costing.ts";
import { classify } from "../../src/lib/offline-queue.ts";

const sql = readFileSync("supabase/migrations/20261230010000_job_costing.sql", "utf8");
const code = (s) => s.replace(/^\s*--.*$/gm, "");
const read = (p) => readFileSync(p, "utf8");
const shell = read("src/app/Shell.tsx");
const routes = read("src/app/api/job/shared.ts") + read("src/app/api/job/addon/route.ts") + read("src/app/api/job/attendance/route.ts");
const pages = ["src/app/data/page.tsx", "src/app/data/[event]/page.tsx", "src/app/data/settings/page.tsx", "src/app/data/org.ts"].map(read).join("\n");
const rule = (ot1_after, ot1_mult = 1.5, ot2_after = null, ot2_mult = null) => ({ ot1_after, ot1_mult, ot2_after, ot2_mult });

test("pay: hourly with one overtime tier", () => {
  assert.deepEqual(payFor(12, { hourly: 50, day: null, min: 5 }, rule(10)), { pay: 650, otHours: 2 });
});
test("pay: two tiers (8 h at 1.5x, after 12 h at 2x)", () => {
  assert.equal(payFor(14, { hourly: 50, day: null, min: null }, rule(8, 1.5, 12, 2)).pay, 900);
});
test("pay: day rate covers up to the threshold, then day/threshold per hour", () => {
  assert.equal(payFor(12, { hourly: null, day: 600, min: null }, rule(10)).pay, 780);
  assert.equal(payFor(9, { hourly: null, day: 600, min: null }, rule(10)).pay, 600);
});
test("pay: minimum hours apply; overtime off; missing rate is unknown, not zero", () => {
  assert.equal(payFor(3, { hourly: 50, day: null, min: 5 }, rule(10)).pay, 250);
  assert.deepEqual(payFor(12, { hourly: 50, day: null, min: null }, rule(null)), { pay: 600, otHours: 0 });
  assert.equal(payFor(12, null, rule(10)), null);
  assert.equal(payFor(12, { hourly: null, day: null, min: null }, rule(10)), null);
});
test("pay math matches the database function's expected results (same cases as tests/db J2)", () => {
  const db = read("tests/db/job-costing/behaviour.sql");
  for (const want of ["= 650", "= 900", "= 780", "= 250"]) assert.ok(db.includes(want), want);
});

test("overtime rule checks match the database constraints", () => {
  assert.equal(ruleProblem(rule(10)), null);
  assert.equal(ruleProblem(rule(null)), null);
  assert.match(ruleProblem(rule(12, 1.5, 10, 2)), /after the first/);
  assert.match(ruleProblem(rule(null, 1.5, 10, 2)), /first overtime threshold/);
  assert.match(ruleProblem(rule(10, 5)), /between 1 and 3/);
  assert.match(ruleProblem(rule(8, 1.5, 12, 1.2)), /at least the first/);
  assert.match(sql, /check \(ot2_after is null or \(ot1_after is not null and ot2_after > ot1_after/);
});

test("attention list and margin bands", () => {
  const none = { ot_hours: 0, hours_waiting: 0, missing_rates: 0, addons_waiting: 0, addons_unbilled: 0, subrentals_overdue: 0, provider_not_invoiced: false, no_approved_quote: false };
  assert.deepEqual(flagLines(none), []);
  const f = flagLines({ ...none, addons_waiting: 2, hours_waiting: 1, ot_hours: 3, provider_not_invoiced: true });
  assert.equal(f[0], "2 add-ons waiting for a price");
  assert.ok(f.includes("1 crew member's hours waiting for approval") && f.includes("3 overtime hours") && f.includes("Outside labor hasn't invoiced yet"));
  assert.equal(marginBand(30), "good"); assert.equal(marginBand(12), "thin"); assert.equal(marginBand(-4), "risk"); assert.equal(marginBand(null), "none");
});

test("offline queue: retries offline/server errors, drops duplicates, stops on refusals", () => {
  assert.equal(classify(200), "done");
  assert.equal(classify(409), "done");
  for (const s of [0, 401, 408, 429, 500, 503]) assert.equal(classify(s), "retry", String(s));
  assert.deepEqual(classify(400, "Check-in opens on show day"), { refused: "Check-in opens on show day" });
});

test("migration sorts after phone alerts and every new table is locked to its functions", () => {
  const all = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
  assert.ok(all.indexOf("20261230010000_job_costing.sql") > all.indexOf("20261229010000_push_notifications.sql"));
  for (const t of ["job_settings", "job_approvers", "cost_rates", "job_cost_lines", "job_subrentals", "job_addons", "job_offline_keys", "job_cost_audit"])
    assert.ok(code(sql).includes(`'${t}'`), t);
  assert.match(sql, /execute format\('alter table public\.%I enable row level security', t\)/);
  assert.match(sql, /execute format\('revoke all on public\.%I from anon, authenticated', t\)/);
});

test("every function is SECURITY DEFINER with an empty search_path, or immutable math", () => {
  const fns = [...code(sql).matchAll(/create or replace function public\.(\w+)\([\s\S]*?\$\$;/g)];
  assert.ok(fns.length >= 20);
  for (const [body, name] of fns) {
    if (name === "job_pay") { assert.match(body, /immutable set search_path = ''/); continue; }
    if (name === "push_level_of") continue; // copied unchanged from 20261229010000 plus two kinds
    assert.match(body, /security definer set search_path = ''/, name);
  }
});

test("costs and margins are only reachable through the approver check", () => {
  for (const f of ["job_overview", "job_show", "job_settings_get", "cost_rate_save", "cost_rate_remove", "job_cost_line_save", "job_cost_line_remove", "job_subrental_save", "job_addons_bill"]) {
    const body = code(sql).split(`function public.${f}(`)[1].split("$$;")[0];
    assert.match(body, /public\.job_is_approver\(p_org\)/, f);
  }
  assert.match(sql, /revoke execute on function public\.%s from public, anon, authenticated/);
  assert.ok(/'job_numbers\(uuid\)'/.test(sql.split("foreach f in array array[")[1]), "job_numbers is not callable directly");
});

test("company decides: only admins change the overtime rule and approvers", () => {
  for (const f of ["job_settings_save", "job_approver_set"]) {
    const body = code(sql).split(`function public.${f}(`)[1].split("$$;")[0];
    assert.match(body, /if not public\.is_org_admin\(p_org\)/, f);
  }
});

test("office sets the price: approval requires a price, and approved add-ons always carry one", () => {
  assert.match(sql, /check \(status not in \('approved', 'billed'\) or unit_price is not null\)/);
  assert.match(sql, /raise exception 'Set the price to bill the client'/);
});

test("offline sends are idempotent and keep the tap time within limits", () => {
  assert.match(sql, /client_key uuid not null unique/);
  assert.match(sql, /create table public\.job_offline_keys/);
  assert.match(sql, /p_at < now\(\) - interval '24 hours'/);
  assert.match(sql, /p_at < now\(\) - interval '3 days' then now\(\)/);
});

test("audit log is immutable", () => {
  assert.match(sql, /create trigger job_cost_audit_no_update before update or delete on public\.job_cost_audit/);
  assert.match(sql, /create trigger job_cost_audit_no_truncate before truncate/);
});

test("add-on photos are private and path-checked", () => {
  assert.match(sql, /values \('job-addons', 'job-addons', false, 3145728, array\['image\/jpeg'\]\)/);
  assert.match(sql, /parts\[2\] = auth\.uid\(\)::text and public\.job_on_show\(ev\)/);
  assert.match(sql, /p_photo_path <> p_event::text \|\| '\/' \|\| auth\.uid\(\)::text \|\| '\/' \|\| p_key::text \|\| '\.jpg'/);
});

test("push levels keep every existing kind and add the two job kinds as work updates", () => {
  const before = read("supabase/migrations/20261229010000_push_notifications.sql").match(/'message', 'signup_join'\) then 'work'/);
  assert.ok(before);
  assert.match(sql, /'message', 'signup_join', 'job_addon', 'job_addon_decided'\) then 'work'/);
});

test("phone endpoints: switch, same-origin, signed in, no caching", () => {
  assert.match(routes, /if \(!featureOn\("job_costing"\)\)/);
  assert.match(routes, /origin !== new URL\(req\.url\)\.origin/);
  assert.match(routes, /sb\.auth\.getUser\(\)/);
  assert.match(routes, /"Cache-Control": "no-store"/);
});

test("pages and menu stay off unless the job_costing switch is on", () => {
  assert.match(pages, /if \(!featureOn\("job_costing"\)\) notFound\(\)/);
  assert.match(pages, /denyInhouseTech\(s\)/);
  assert.match(shell, /\["\/data", "Data", "plans", kind === "production" && featureOn\("job_costing"\)\]/);
  assert.match(read("src/app/data/actions.ts"), /if \(!featureOn\("job_costing"\)\) redirect\("\/"\)/);
  assert.match(read("src/app/events/[id]/CheckIn.tsx"), /const queuedTaps = featureOn\("job_costing"\)/);
  assert.match(read("src/app/events/[id]/page.tsx"), /featureOn\("job_costing"\) && \(role === "production"/);
});

test("uuid check", () => {
  assert.ok(isUuid("60000000-0000-0000-0000-000000000001"));
  assert.ok(!isUuid("x") && !isUuid(null) && !isUuid("60000000-0000-0000-0000-00000000000"));
});
