// Crew desk rules (src/lib/labor-home.ts). Pure functions: run anywhere with Node 22.
import { test } from "node:test";
import assert from "node:assert/strict";
import { crewDeskOrg, deskRows, deskTotals, hoursToReview } from "../../src/lib/labor-home.ts";
// The role dashboards ship disabled; these tests cover them switched on (experience-switches.render.test.mjs covers off).
process.env.MAVS_FEATURES = "production_home,crew_desk_home,planner_home,staff_home";

const mem = (kind, role = "member") => [{ org_id: "o1", role, orgs: { kind } }];
test("who gets the crew desk", () => {
  assert.equal(crewDeskOrg({ isFreelancer: false, memberships: mem("labor") }, null), "o1", "labor-provider office staff");
  assert.equal(crewDeskOrg({ isFreelancer: false, memberships: mem("labor", "admin") }, null), "o1");
  assert.equal(crewDeskOrg({ isFreelancer: false, memberships: mem("production") }, "labor"), "o1", "production Labor department");
  assert.equal(crewDeskOrg({ isFreelancer: false, memberships: mem("production", "admin") }, "labor"), null, "production admins keep the production dashboard");
  assert.equal(crewDeskOrg({ isFreelancer: false, memberships: mem("production") }, "warehouse"), null);
  assert.equal(crewDeskOrg({ isFreelancer: false, memberships: mem("production") }, null), null);
  assert.equal(crewDeskOrg({ isFreelancer: true, memberships: mem("labor") }, null), null, "dual-role keeps the shared home");
  assert.equal(crewDeskOrg({ isFreelancer: false, memberships: mem("planner") }, null), null);
  assert.equal(crewDeskOrg({ isFreelancer: false, memberships: mem("labor"), membershipsError: true }, null), null);
});
const r = (id, status, headcount, date = "2026-12-14", org = "L") => ({ id, event_id: "e", position: "A1", work_date: date, call_time: "07:00:00", headcount, status, labor_org: org, events: null });
test("desk rows: own org, upcoming, routed or filled; counts and seats to fill", () => {
  const rows = deskRows([r("a", "routed", 4), r("b", "filled", 2), r("c", "draft", 1), r("d", "routed", 1, "2026-12-11"), r("e", "routed", 3, "2026-12-14", "X")],
    [{ request_id: "a", status: "confirmed" }, { request_id: "a", status: "sent" }, { request_id: "a", status: "declined" }, { request_id: "b", status: "sent" }], "L", "2026-12-12");
  assert.deepEqual(rows.map((x) => [x.id, x.confirmed, x.waiting, x.declined, x.open]), [["a", 1, 1, 1, 2], ["b", 2, 1, 0, 0]]);
  assert.deepEqual(deskTotals(rows), { openSeats: 2, waiting: 2, needsAction: 1 });
});
test("hours to review: only this labor org's crew, submitted, oldest first", () => {
  const h = (id, org, status, at) => ({ offer_id: id, event_id: "e", hours: 10, status, submitted_at: at, offers: { staffing_requests: { labor_org: org, position: "A1", work_date: "2026-12-10" } }, events: null });
  assert.deepEqual(hoursToReview([h("2", "L", "submitted", "2026-12-11T02:00Z"), h("1", "L", "submitted", "2026-12-10T22:00Z"), h("3", "X", "submitted", "2026-12-10T00:00Z"), h("4", "L", "approved", null)], "L").map((x) => x.offer_id), ["1", "2"]);
});
