import { test } from "node:test";
import assert from "node:assert/strict";
import { lookupIntent, lookupWindow } from "../../src/lib/ai-account-intent.ts";
import { accountLookup } from "../../src/lib/ai-account-lookups.ts";

test("recognizes bounded read requests and rejects mutations", () => {
  for (const [q, intent] of [
    ["What gigs do I have this week?", "personal_schedule"],
    ["Which quotes are pending?", "quotes"],
    ["Who is assigned to tomorrow's show?", "crew"],
    ["Which crew positions still need filling?", "vacancies"],
    ["How many members are using AI this month?", "admin_usage"],
    ["Show our events this week", "schedule"],
  ]) assert.equal(lookupIntent(q), intent);
  for (const q of ["Book a freelancer", "Please send a quote", "What if you delete my schedule?", "Assign crew"])
    assert.equal(lookupIntent(q), null);
});
test("date windows use the platform date and reject unsupported dates", () => {
  assert.deepEqual(lookupWindow("this week", "2026-12-30"), { start: "2026-12-27", end: "2027-01-02" });
  assert.deepEqual(lookupWindow("next week", "2026-12-30"), { start: "2027-01-03", end: "2027-01-09" });
  assert.deepEqual(lookupWindow("tomorrow", "2026-12-31"), { start: "2027-01-01", end: "2027-01-01" });
  assert.equal(lookupWindow("last month", "2026-12-30"), null);
  assert.equal(lookupWindow("2026-02-30", "2026-12-30"), null);
  assert.equal(lookupWindow("today", "invalid"), null);
});

function fake({ orgs = [], tech = false, admin = [], records = [], clock = "2026-12-30" } = {}) {
  const calls = [];
  return {
    calls,
    rpc(name, args) {
      calls.push(["rpc", name, args]);
      const data = name === "pilot_today" ? clock : name === "is_inhouse_tech" ? tech :
        name === "my_admin" ? admin : null;
      return Promise.resolve({ data, error: null });
    },
    from(table) {
      calls.push(["from", table]);
      const b = {};
      for (const method of ["select", "eq", "in", "gte", "lte", "order", "limit", "neq"])
        b[method] = (...args) => { calls.push([method, ...args]); return b; };
      b.then = (resolve, reject) => Promise.resolve({ data: table === "memberships" ? orgs : records, error: null }).then(resolve, reject);
      return b;
    },
  };
}
test("personal calls are explicitly scoped to the authenticated user", async () => {
  const sb = fake();
  const r = await accountLookup(sb, "user-1", "What gigs do I have this week?", false);
  assert.equal(r.handled, true);
  assert.ok(sb.calls.some(c => c[0] === "eq" && c[1] === "freelancer_id" && c[2] === "user-1"));
});
test("in-house technicians and ambiguous companies cannot read office information", async () => {
  const org = { org_id: "org-1", orgs: { kind: "production" } };
  for (const sb of [fake({ orgs: [org], tech: true }), fake({ orgs: [org, org] })]) {
    const r = await accountLookup(sb, "u", "Which quotes are pending?", true);
    assert.equal(r.handled, true);
    assert.ok(!sb.calls.some(c => c[0] === "from" && c[1] === "quote_requests"));
  }
});
test("company data requires advanced access and admin summaries require an admin session", async () => {
  const sb = fake({ orgs: [{ org_id: "org-1", orgs: { kind: "planner" } }] });
  const r = await accountLookup(sb, "u", "Which quotes are pending?", false);
  assert.match(r.answer, /advanced/);
  assert.ok(!sb.calls.some(c => c[1] === "quote_requests"));
  const admin = fake();
  await accountLookup(admin, "u", "How many members are using AI this month?", true);
  assert.ok(!admin.calls.some(c => c[1] === "ai_usage_admin_summary"));
});
test("planner quote lookup filters by the signed-in membership", async () => {
  const sb = fake({ orgs: [{ org_id: "org-1", orgs: { kind: "planner" } }] });
  await accountLookup(sb, "u", "Which quotes are pending?", true);
  assert.ok(sb.calls.some(c => c[0] === "eq" && c[1] === "briefs.planner_org" && c[2] === "org-1"));
});
