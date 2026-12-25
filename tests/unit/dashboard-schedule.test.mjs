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

test("view and date selection reject invalid URLs and preserve legacy month links", async () => {
  const { dashboardDate, dashboardView, validDashboardDate } = await import("../../src/lib/dashboard-schedule.ts");
  assert.equal(dashboardView("year"), "year");
  assert.equal(dashboardView("agenda"), "agenda");
  assert.equal(dashboardView("invalid"), "month");
  assert.equal(validDashboardDate("2027-02-29"), false);
  assert.equal(validDashboardDate("2028-02-29"), true);
  assert.equal(dashboardDate("2027-02-30", "2027-01", "2026-12-24"), "2027-01-01");
  assert.equal(dashboardDate(undefined, undefined, "2026-12-24"), "2026-12-24");
  assert.equal(dashboardDate("2027-01-14", "2026-12", "2026-12-24"), "2027-01-14");
});
test("week navigation crosses years and leap days", async () => {
  const { dashboardWeek, shiftDashboardDate } = await import("../../src/lib/dashboard-schedule.ts");
  assert.deepEqual(dashboardWeek("2027-01-01"), [
    "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02",
  ]);
  assert.equal(shiftDashboardDate("2028-02-28", 1), "2028-02-29");
  assert.equal(shiftDashboardDate("1900-01-01", -1), null);
  assert.deepEqual(dashboardWeek("invalid"), []);
});
test("year counts include shows spanning a month boundary only once", async () => {
  const { dashboardShowsInRange } = await import("../../src/lib/dashboard-schedule.ts");
  const shows = [show("cross", "2026-12-30", "2027-01-03"), show("cancelled", "2027-01-01", "2027-01-02", "canceled")];
  assert.deepEqual(dashboardShowsInRange(shows, "2027-01-01", "2027-01-31").map(s => s.id), ["cross"]);
});
