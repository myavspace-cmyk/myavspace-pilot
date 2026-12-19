// Production dashboard rules (src/lib/production-home.ts). Pure functions: run anywhere with Node 22.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, crewCount, isProductionMember, quotePipeline, recentWraps, staffingGaps, upcomingShows } from "../../src/lib/production-home.ts";
// The role dashboards ship disabled; these tests cover them switched on (experience-switches.render.test.mjs covers off).
process.env.MAVS_FEATURES = "production_home,crew_desk_home,planner_home,staff_home";

const T = "2026-12-12";
const ev = (id, start, end, org = "p1") => ({ id, name: `Show ${id}`, venue: null, city: null, start_date: start, end_date: end, status: "approved", production_org: org });
const mem = (kind) => [{ org_id: "p1", orgs: { kind } }];

test("who gets the production dashboard", () => {
  assert.equal(isProductionMember({ isFreelancer: false, memberships: mem("production") }), "p1");
  assert.equal(isProductionMember({ isFreelancer: true, memberships: mem("production") }), null, "dual-role keeps the shared home");
  assert.equal(isProductionMember({ isFreelancer: false, memberships: mem("labor") }), null);
  assert.equal(isProductionMember({ isFreelancer: false, memberships: mem("planner") }), null);
  assert.equal(isProductionMember({ isFreelancer: false, memberships: [] }), null);
  assert.equal(isProductionMember({ isFreelancer: false, memberships: mem("production"), membershipsError: true }), null);
});

test("dates: month and year boundaries", () => {
  assert.equal(addDays("2026-12-25", 14), "2027-01-08");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
});

test("upcoming shows: running now and starting within 14 days, own company only", () => {
  const list = upcomingShows([ev("run", "2026-12-10", "2026-12-12"), ev("edge", "2026-12-26", "2026-12-27"), ev("late", "2026-12-27", "2026-12-28"),
    ev("past", "2026-12-01", "2026-12-11"), ev("other", "2026-12-14", "2026-12-14", "p2")], "p1", T);
  assert.deepEqual(list.map((e) => e.id), ["run", "edge"]);
});

test("recent wraps: ended before today, within 30 days, newest first", () => {
  const list = recentWraps([ev("y", "2026-12-10", "2026-12-11"), ev("old", "2026-11-01", "2026-11-11"), ev("w", "2026-11-20", "2026-11-22"), ev("today", "2026-12-12", "2026-12-12")], "p1", T);
  assert.deepEqual(list.map((e) => e.id), ["y", "w"]);
});

const req = (id, status, headcount, date = "2026-12-14", ev_ = "a") => ({ id, event_id: ev_, position: "A1", work_date: date, call_time: "07:00:00", headcount, status, labor_org: null });
test("staffing gaps: open seats, stage, filled and past excluded, confirmed capped at headcount", () => {
  const gaps = staffingGaps([req("draft", "draft", 2), req("routed", "routed", 3), req("filled", "filled", 2), req("past", "routed", 1, "2026-12-11"), req("over", "routed", 1)],
    [{ request_id: "routed", status: "confirmed" }, { request_id: "routed", status: "sent" }, { request_id: "over", status: "confirmed" }, { request_id: "over", status: "confirmed" }], T);
  assert.deepEqual(gaps.map((g) => [g.id, g.confirmed, g.open, g.stage]), [["draft", 0, 2, "not_routed"], ["routed", 1, 2, "with_labor"]]);
});

test("crew count per show: filled requests count as fully staffed", () => {
  assert.deepEqual(crewCount("a", [req("r1", "filled", 2), req("r2", "routed", 3), req("x", "routed", 9, T, "b")], [{ request_id: "r2", status: "confirmed" }]), { need: 5, have: 3 });
});

test("quote pipeline", () => {
  const q = (status) => ({ id: status, event_id: "a", title: "t", amount: 1, status });
  const p = quotePipeline([q("draft"), q("sent"), q("changes"), q("approved"), q("declined")]);
  assert.deepEqual(p.awaiting.map((x) => x.id), ["sent", "changes"]); assert.deepEqual(p.drafts.map((x) => x.id), ["draft"]);
});
