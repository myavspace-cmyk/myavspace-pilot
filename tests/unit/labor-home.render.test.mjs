// Renders the REAL CrewDeskHome and the REAL home page for labor-provider staff and a production Labor department, with a
// fake Supabase client. Covers normal data, every load error, empty states, the clock fallback, and routing (who gets the
// crew desk vs the production dashboard vs the shared home). Runs in CI; skipped locally without node_modules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeSupabase } from "./support/fake-supabase.mjs";

let render, prerender, Desk, Home, loadError = null;
try {
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  ({ prerenderToNodeStream: prerender } = await import("react-dom/static"));
  ({ default: Desk } = await import("../../src/app/CrewDeskHome.tsx"));
  ({ default: Home } = await import("../../src/app/page.tsx"));
} catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;

const ok = (data) => ({ data, error: null });
const bad = { data: null, error: { message: "permission denied" } };
const T = "2026-12-12";
const req = (id, ev, pos, date, head, status) => ({ id, event_id: ev, position: pos, work_date: date, call_time: "07:00:00", headcount: head, status, labor_org: "L", events: { name: ev === "e1" ? "Harbor Tech Expo" : "Evergreen Awards Gala", venue: "Pier 9", city: "Seattle" } });
const fixture = (o = {}) => ({
  tables: {
    staffing_requests: ok([req("r1", "e1", "V1 — Video Engineer", "2026-12-16", 2, "routed"), req("r2", "e2", "Stagehand", "2026-12-19", 6, "routed"), req("r3", "e2", "A1 — Audio Engineer", "2026-12-19", 1, "filled")]),
    offers: ok([{ request_id: "r1", status: "confirmed" }, { request_id: "r1", status: "sent" }, { request_id: "r2", status: "confirmed" }, { request_id: "r2", status: "declined" }]),
    worked_hours: ok([{ offer_id: "o9", event_id: "e0", hours: 11, status: "submitted", submitted_at: "2026-12-10T23:00:00Z", offers: { staffing_requests: { labor_org: "L", position: "A2 — Audio Tech", work_date: "2026-12-09" } }, events: { name: "Riverside Launch" } },
      { offer_id: "o8", event_id: "e0", hours: 9, status: "submitted", submitted_at: "2026-12-10T22:00:00Z", offers: { staffing_requests: { labor_org: "OTHER", position: "LD", work_date: "2026-12-09" } }, events: { name: "Riverside Launch" } }]),
    gigs: ok([{ id: "g1", event_id: "e2", rate: 42.5, status: "open", gig_applications: [{ status: "applied" }, { status: "applied" }, { status: "withdrawn" }], staffing_requests: { position: "Stagehand", work_date: "2026-12-19" }, events: { name: "Evergreen Awards Gala" } }]),
    crew_invoices: ok([{ id: "ci1", number: "CI-0007", total: 1062.5, status: "sent", created_at: "2026-12-11T15:00:00Z" }]),
    labor_roster: { data: null, count: 14, error: null },
    ...o.tables },
  rpc: { ...o.rpc },
});
const TODO = [{ kind: "hours", title: "Review worked hours", event_name: "Riverside Launch", link: "/events/e0", due: "2026-12-11" }];
async function desk(o = {}, props = {}) {
  return render(await Desk({ sb: fakeSupabase(fixture(o)), laborOrg: "L", orgName: "Lakeside Labor", kind: "labor", todo: TODO, todoError: false, today: T, todayFallback: false, ...props }));
}
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const count = (h, id) => (h.match(new RegExp(`data-testid="${id}"`, "g")) ?? []).length;

test("Crew desk: requests with crew counts, hours to review (own crew only), gig applicants, invoices, roster", { skip }, async () => {
  const h = await desk(); const t = text(h);
  if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML prod-desk-normal ${Buffer.from(h).toString("base64")}`);
  assert.equal(count(h, "desk-row"), 3);
  assert.match(t, /1 of 2 confirmed/); assert.match(t, /1 waiting/); assert.match(t, /1 of 6 confirmed/); assert.match(t, /1 declined/); assert.match(t, /5 to fill/); assert.match(t, /Covered/);
  assert.equal(count(h, "desk-offers-out"), 1, "1 confirmed + 1 waiting of 2 is not 'Covered'");
  assert.equal((t.match(/Covered/g) ?? []).length, 1, "only the filled request is Covered");
  assert.match(h, /data-testid="tile-open"[^>]*>.*?<b>5<\/b>/s); assert.match(h, /data-testid="tile-waiting"[^>]*>.*?<b>1<\/b>/s);
  assert.equal(count(h, "desk-hour"), 1, "another labor company's crew hours are not shown"); assert.match(t, /11 h/);
  assert.match(t, /2 applied/); assert.match(t, /\$42\.50\/h/); assert.match(t, /\$1,062\.50/); assert.match(h, /data-testid="tile-roster"[^>]*>.*?<b>14<\/b>/s);
  assert.match(t, /overdue/); assert.match(h, /href="\/gigs"/); assert.match(t, /Crew Roster/);
  assert.doesNotMatch(h, /data-testid="(load-error|clock-fallback)"/);
  const ids = [...h.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]); assert.equal(new Set(ids).size, ids.length);
});
test("Crew desk (production Labor department): staff roster wording, no Gigs link", { skip }, async () => {
  const h = await desk({}, { kind: "department", orgName: "Northwind Productions" });
  if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML prod-desk-department ${Buffer.from(h).toString("base64")}`);
  assert.match(text(h), /Staff Roster/); assert.doesNotMatch(h, /href="\/gigs"/);
});
test("Crew desk: each failed query shows its own error, never an empty state", { skip }, async () => {
  const h = await desk({ tables: { staffing_requests: bad, worked_hours: bad, gigs: bad, crew_invoices: bad, labor_roster: bad } }, { todoError: true, todo: [] });
  if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML prod-desk-errors ${Buffer.from(h).toString("base64")}`);
  const t = text(h);
  for (const w of ["staffing requests", "submitted hours", "open gigs", "crew invoices", "your to-do list"]) assert.match(t, new RegExp(`Couldn't load ${w}`));
  assert.doesNotMatch(t, /No upcoming requests|No hours waiting|No open gigs posted|No crew invoices waiting|Nothing waiting/);
  for (const id of ["tile-open", "tile-hours", "tile-gigs", "tile-invoices", "tile-roster"]) assert.match(h, new RegExp(`data-testid="${id}"[^>]*>.*?<b>—</b>`, "s"));
  const offErr = text(await desk({ tables: { offers: bad } }));
  assert.match(offErr, /Couldn't load staffing requests/, "crew answers failing is a staffing error too");
});
test("Crew desk: empty and clock fallback", { skip }, async () => {
  const t = text(await desk({ tables: { staffing_requests: ok([]), offers: ok([]), worked_hours: ok([]), gigs: ok([]), crew_invoices: ok([]) } }, { todo: [] }));
  assert.match(t, /No upcoming requests routed to you/); assert.match(t, /No hours waiting for review/); assert.match(t, /No open gigs posted/); assert.match(t, /No crew invoices waiting/);
  assert.match(await desk({}, { todayFallback: true }), /data-testid="clock-fallback"/);
});

// ---------- Home page routing ----------
const M = (kind, role = "member", id = "L") => [{ org_id: id, role, orgs: { id, name: kind === "labor" ? "Lakeside Labor" : "Northwind Productions", kind } }];
async function homePage(who, { dept = null, rpc = {}, tables = {} } = {}) {
  const sb = fakeSupabase({ tables: { events: ok([]), notifications: { data: null, count: 0, error: null }, ...fixture().tables, memberships: ok(dept === undefined ? null : { department: dept }), ...tables },
    rpc: { action_items: ok(TODO), content_live: ok([]), pilot_today: ok(T), is_inhouse_tech: ok(false), sees_gear: ok(false), ...rpc } });
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "u1", email: "kim@example.com" }, profile: { id: "u1", full_name: "Kim Lee" }, membershipsError: false, freelancerOf: [], isFreelancer: false, ...who };
  const { prelude } = await prerender(await Home({ searchParams: Promise.resolve({}) }));
  let h = ""; for await (const c of prelude) h += c; return h;
}
test("Home: labor provider staff and production Labor department get the crew desk", { skip }, async () => {
  assert.match(await homePage({ memberships: M("labor") }), /data-testid="crew-desk"/);
  const d = await homePage({ memberships: M("production") }, { dept: "labor" });
  assert.match(d, /data-testid="crew-desk"/); assert.match(text(d), /Labor department/); assert.match(d, /data-ad-slot="dashboard"/);
});
test("Home: production admin, warehouse dept, in-house tech, failed tech check, dual-role and planner do not get the crew desk", { skip }, async () => {
  assert.match(await homePage({ memberships: M("production", "admin") }, { dept: "labor" }), /data-testid="production-home"/);
  assert.match(await homePage({ memberships: M("production") }, { dept: "warehouse" }), /data-testid="production-home"/);
  assert.match(await homePage({ memberships: M("production") }, { dept: null, tables: { memberships: bad } }), /data-testid="production-home"/, "department lookup failed: production dashboard");
  for (const [who, opt] of [[{ memberships: M("production") }, { dept: "labor", rpc: { is_inhouse_tech: ok(true) } }], [{ memberships: M("production") }, { dept: "labor", rpc: { is_inhouse_tech: bad } }],
    [{ memberships: M("labor"), isFreelancer: true, freelancerOf: [{ labor_org: "L", orgs: { id: "L", name: "Lakeside Labor" } }] }, {}],
    [{ memberships: [{ org_id: "a1", role: "admin", orgs: { id: "a1", name: "Acme Planning", kind: "planner" } }] }, {}]]) {
    const h = await homePage(who, opt);
    assert.doesNotMatch(h, /data-testid="crew-desk"/);
  }
});
