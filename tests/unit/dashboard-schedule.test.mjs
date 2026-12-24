import { test } from "node:test";
import assert from "node:assert/strict";
import { dashboardMonth, dashboardMonthGrid, dashboardShowsOnDate, shiftDashboardMonth, upcomingDashboardShows } from "../../src/lib/dashboard-schedule.ts";

const show = (id, start_date, end_date, status = "approved") => ({
  id, name: id, venue: null, city: null, start_date, end_date, status,
  plannerName: null, productionName: null, laborNames: [],
});
test("month navigation validates input and crosses years", () => {
  assert.equal(dashboardMonth("2026-13", "2026-12-24"), "2026-12");
  assert.equal(dashboardMonth("2027-01", "2026-12-24"), "2027-01");
  assert.equal(shiftDashboardMonth("2026-12", 1), "2027-01");
  assert.equal(shiftDashboardMonth("2027-01", -1), "2026-12");
  assert.equal(shiftDashboardMonth("1900-01", -1), null);
  assert.equal(shiftDashboardMonth("2100-12", 1), null);
});
test("calendar has six weeks and handles leap days", () => {
  const days = dashboardMonthGrid("2028-02");
  assert.equal(days.length, 42);
  assert.equal(days[0], "2028-01-30");
  assert.ok(days.includes("2028-02-29"));
  assert.deepEqual(dashboardMonthGrid("invalid"), []);
});
test("multi-day and ongoing shows appear, cancelled and past shows do not", () => {
  const shows = [show("later", "2027-01-02", "2027-01-03"), show("running", "2026-12-23", "2026-12-25"),
    show("past", "2026-12-20", "2026-12-23"), show("cancelled", "2026-12-24", "2026-12-24", "cancelled")];
  assert.deepEqual(dashboardShowsOnDate(shows, "2026-12-24").map(s => s.id), ["running"]);
  assert.deepEqual(upcomingDashboardShows(shows, "2026-12-24").map(s => s.id), ["running", "later"]);
});
