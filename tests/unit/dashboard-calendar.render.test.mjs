import { test } from "node:test";
import assert from "node:assert/strict";

let render, Dashboard, loadError;
try {
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  ({ default: Dashboard } = await import("../../src/app/DashboardSchedule.tsx"));
} catch (e) { loadError = e; }
if (loadError && process.env.CI) throw loadError;
const skip = loadError ? "React or TypeScript unavailable" : false;
const shows = [
  { id: "one", name: "Summit", start_date: "2026-12-30", end_date: "2027-01-03", status: "confirmed", venue: "Hall", city: "Orlando", plannerName: null, productionName: "AV Co", laborNames: [] },
  { id: "two", name: "Gala", start_date: "2026-12-20", end_date: "2026-12-21", status: "confirmed", venue: null, city: null, plannerName: null, productionName: null, laborNames: [] },
  { id: "three", name: "Cancelled show", start_date: "2027-01-01", end_date: "2027-01-01", status: "cancelled", venue: null, city: null, plannerName: null, productionName: null, laborNames: [] },
];
function page(props = {}) {
  return render(Dashboard({ shows, today: "2026-12-24", clockFallback: false, error: false, ...props }));
}
test("dashboard exposes all views and shows multi-day events across year boundary", { skip }, () => {
  const month = page({ view: "month", date: "2027-01-01" });
  for (const view of ["Year", "Month", "Week", "Agenda"]) assert.match(month, new RegExp(">" + view + "<"));
  assert.match(month, /Summit/);
  assert.doesNotMatch(month, /Cancelled show/);
  assert.match(month, /view=month&amp;date=2026-12-01/);
  const year = page({ view: "year", date: "2027-01-01" });
  assert.equal((year.match(/class="ds-mini"/g) ?? []).length, 12);
  assert.match(year, /view=month&amp;date=2027-01-01/);
  const week = page({ view: "week", date: "2027-01-01" });
  assert.equal((week.match(/class="ds-week-day/g) ?? []).length, 7);
  assert.match(week, /Summit/);
  const agenda = page({ view: "agenda" });
  assert.match(agenda, /Upcoming shows/);
  assert.match(agenda, /Past shows/);
  assert.match(agenda, /Gala/);
});
test("failed loads do not show an empty calendar", { skip }, () => {
  const html = page({ view: "year", error: true });
  assert.match(html, /role="alert"/);
  assert.doesNotMatch(html, /class="ds-mini"/);
});

test("every dashboard calendar view links to history", { skip }, () => {
  for (const view of ["year", "month", "week", "agenda"]) {
    const html = page({ view });
    assert.match(html, /href="\/history"/);
    assert.match(html, /aria-label="History — past shows and notes"/);
  }
});
