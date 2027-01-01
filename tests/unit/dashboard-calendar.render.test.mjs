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

test("the calendar page: real shows and teams, its own links, and a failed load is an error", { skip }, async () => {
  const { fakeSupabase } = await import("./support/fake-supabase.mjs");
  const { default: Calendar } = await import("../../src/app/calendar/page.tsx");
  const ev = { id: "e1", name: "Summit", venue: "Hall", city: "Orlando", start_date: "2026-12-30", end_date: "2026-12-31", status: "approved", production_org: "p1", planner: null, production: { name: "AV Co" }, labor: null };
  const open = async (events, sp = {}) => {
    globalThis.__TEST_SESSION__ = { supabase: fakeSupabase({ tables: { events, staffing_requests: { data: [{ event_id: "e1", labor_org: "l1" }], error: null }, orgs: { data: [{ id: "l1", name: "Crew Co" }], error: null } }, rpc: { pilot_today: { data: "2026-12-24", error: null } } }),
      user: { id: "u1", email: "a@example.com" }, profile: { full_name: "Ana Diaz" }, memberships: [], isFreelancer: true };
    return render(await Calendar({ searchParams: Promise.resolve(sp) }));
  };
  const html = await open({ data: [ev], error: null, count: 1 }, { view: "month", date: "2026-12-01" });
  assert.match(html, /data-shell="\/calendar"/); assert.match(html, /Summit/); assert.match(html, /Crew Co/);
  assert.match(html, /href="\/calendar\?view=week&amp;date=/); assert.doesNotMatch(html, /href="\/\?/, "views stay on the calendar page");
  assert.match(await open({ data: [ev], error: null, count: 5 }), /role="alert"/, "a partial list is an error, not a calendar");
  await assert.rejects(() => open({ data: [], error: null, count: 0 }, { msg: "Done" }), /redirect\(\/schedule\?v=agenda&msg=Done\)/, "old links with a result still reach the schedule");
});
