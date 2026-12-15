// Renders the REAL PlannerHome and the REAL home page for event planners (fake Supabase, fictional data): decisions
// waiting (quotes, proposed changes), upcoming shows, quote requests, invoices, recent shows, errors, and routing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeSupabase } from "./support/fake-supabase.mjs";
// The role dashboards ship disabled; these tests cover them switched on (experience-switches.render.test.mjs covers off).
process.env.MAVS_FEATURES = "production_home,crew_desk_home,planner_home,staff_home";

let render, prerender, PH, Home, loadError = null;
try {
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  ({ prerenderToNodeStream: prerender } = await import("react-dom/static"));
  ({ default: PH } = await import("../../src/app/PlannerHome.tsx"));
  ({ default: Home } = await import("../../src/app/page.tsx"));
} catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;
const ok = (data) => ({ data, error: null });
const bad = { data: null, error: { message: "permission denied" } };
const T = "2026-12-12";
const ev = (id, name, s, e, o = {}) => ({ id, name, venue: "Lakeside Convention Center", city: "Chicago", start_date: s, end_date: e, status: o.status ?? "approved", production_org: "p1", planner_org: o.planner ?? "a1",
  planner: { name: "Acme Planning" }, production: { name: "Northwind Productions" }, labor: null });
const EVS = [ev("e1", "Northwind Summit 2026", "2026-12-20", "2026-12-21", { status: "staffing" }), ev("e2", "Spring Kickoff", "2027-03-02", "2027-03-03"), ev("e3", "Riverside Launch", "2026-12-08", "2026-12-09"),
  ev("x", "Other planner's show", "2026-12-15", "2026-12-15", { planner: "a2" })];
const fixture = (o = {}) => ({ tables: {
  briefs: ok([{ id: "b1", title: "Bayview product launch", start_date: "2027-01-20", deadline: "2026-12-18", status: "open", quote_requests: [{ status: "quoted" }, { status: "requested" }, { status: "declined" }] }]),
  quotes: ok([{ id: "q1", event_id: "e1", title: "Summit AV package", amount: 48250, status: "sent" }]),
  change_requests: ok([{ id: "c1", event_id: "e1", title: "Add breakout room C", status: "proposed" }]),
  invoices: { data: [{ id: "i1", number: "INV-1042", total: 12500, status: "sent", due_date: "2026-12-10", event_id: "e3" }], count: 1, error: null }, ...o.tables } });
const TODO = [{ kind: "quote", title: "Approve quote", event_name: "Northwind Summit 2026", link: "/events/e1/money", due: null }];
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
async function ph(o = {}, props = {}) {
  const h = render(await PH({ sb: fakeSupabase(fixture(o)), orgId: "a1", orgName: "Acme Planning", todo: TODO, todoError: false, events: EVS, eventsError: false, today: T, todayFallback: false, ...props }));
  if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML prod-planner-${props.name ?? (o.tables ? "errors" : "normal")} ${Buffer.from(h).toString("base64")}`);
  return h;
}
test("Planner home: decisions, shows (own only), quote requests, invoices, recent", { skip }, async () => {
  const h = await ph(); const t = text(h);
  assert.match(t, /Summit AV package/); assert.match(t, /\$48,250\.00/); assert.match(t, /Add breakout room C/); assert.match(h, /data-testid="tile-decide"[^>]*>.*?<b>2<\/b>/s);
  assert.match(t, /Northwind Summit 2026/); assert.doesNotMatch(t, /Other planner's show/); assert.doesNotMatch(t, /Spring Kickoff ·/);
  assert.match(t, /1 of 3 quoted/); assert.match(t, /Compare quotes/); assert.match(t, /INV-1042/); assert.match(t, /Overdue/); assert.match(t, /Billing is off in the pilot/);
  assert.match(h, /href="\/events\/e3\/recap"/); assert.match(h, /href="\/events\/e1\/money"/);
  assert.doesNotMatch(h, /data-testid="load-error"/);
});
test("Planner home: each failed query shows an error", { skip }, async () => {
  const t = text(await ph({ tables: { briefs: bad, quotes: bad, change_requests: ok([]), invoices: bad } }, { todoError: true, todo: [] }));
  for (const w of ["quotes and changes", "quote requests", "invoices", "your to-do list"]) assert.match(t, new RegExp(`Couldn't load ${w}`));
  assert.doesNotMatch(t, /Nothing waiting for your approval|No open requests|No invoices waiting/);
  const ee = text(await ph({}, { events: [], eventsError: true, name: "events-error" }));
  assert.match(ee, /Couldn't load your shows, so quotes and changes can't be listed/); assert.match(ee, /Couldn't load your shows, so invoices can't be listed/);
  assert.doesNotMatch(ee, /Nothing waiting for your approval|No invoices waiting/, "shows failing means dependent lists are unknown, not empty");
});
async function homePage(who) {
  const sb = fakeSupabase({ tables: { events: ok(EVS), notifications: { data: null, count: 0, error: null }, ...fixture().tables }, rpc: { action_items: ok(TODO), content_live: ok([]), pilot_today: ok(T), is_inhouse_tech: ok(false), sees_gear: ok(false), handles_crew: ok(false), my_features_off: ok([]) } });
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "u1", email: "pat@example.com" }, profile: { id: "u1", full_name: "Pat Moore" }, membershipsError: false, freelancerOf: [], isFreelancer: false, ...who };
  const { prelude } = await prerender(await Home({ searchParams: Promise.resolve({}) })); let h = ""; for await (const c of prelude) h += c; return h;
}
const PL = [{ org_id: "a1", role: "admin", orgs: { id: "a1", name: "Acme Planning", kind: "planner" } }];
test("Home: planners get the planner home; dual-role and failed membership lookups don't", { skip }, async () => {
  const h = await homePage({ memberships: PL }); assert.match(h, /data-testid="planner-home"/); assert.match(h, /data-ad-slot="dashboard"/);
  assert.doesNotMatch(await homePage({ memberships: PL, isFreelancer: true, freelancerOf: [{ labor_org: "l1", orgs: { id: "l1", name: "Lakeside" } }] }), /data-testid="planner-home"/);
  assert.doesNotMatch(await homePage({ memberships: PL, membershipsError: true }), /data-testid="planner-home"/);
});

test("Planner home: exact counts and labelled partial totals when lists are cut", { skip }, async () => {
  const f = fixture();
  const h = await ph({ tables: { quotes: { ...f.tables.quotes, count: 25 }, change_requests: { ...f.tables.change_requests, count: 3 }, briefs: { ...f.tables.briefs, count: 14 }, invoices: { ...f.tables.invoices, count: 12 } } }, { name: "counts" });
  const t = text(h);
  assert.match(h, /data-testid="tile-decide"[^>]*>.*?<b>28<\/b>/s); assert.match(t, /Showing 2 of 28/);
  assert.match(h, /data-testid="tile-briefs"[^>]*>.*?<b>14<\/b>/s); assert.match(t, /And 13 more in Quote requests/);
  assert.match(h, /And 13 more in <a (?=[^>]*class="linkbtn")[^>]*href="\/requests"[^>]*>Quote requests<\/a>/, "inline link uses the app link style (not browser-default blue)");
  assert.match(h, /data-testid="tile-invoices"[^>]*>.*?<b>12<\/b>/s); assert.match(t, /Total of the 1 shown \(of 12\)/);
});
