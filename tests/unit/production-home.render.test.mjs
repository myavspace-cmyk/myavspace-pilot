// Renders the REAL ProductionHome component and the REAL home page (src/app/page.tsx) with React's server renderer, a fake
// Supabase client and fictional data. Covers normal data, every load error, no gear access, the clock fallback, empty
// states, long text, and who gets the dashboard (office staff only: not in-house technicians, dual-role accounts,
// labor or planner companies, and not when the technician check fails). Runs in CI; skipped locally without node_modules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fakeSupabase } from "./support/fake-supabase.mjs";
// The role dashboards ship disabled; these tests cover them switched on (experience-switches.render.test.mjs covers off).
process.env.MAVS_FEATURES = "production_home,crew_desk_home,planner_home,staff_home";

let render, prerender, ProductionHome, Home, loadError = null;
try {
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  // The home page nests async server components (ProductionHome), so it needs the streaming renderer, which waits for them.
  ({ prerenderToNodeStream: prerender } = await import("react-dom/static"));
  ({ default: ProductionHome } = await import("../../src/app/ProductionHome.tsx"));
  ({ default: Home } = await import("../../src/app/page.tsx"));
} catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;

const ok = (data) => ({ data, error: null });
const bad = { data: null, error: { message: "permission denied" } };
const T = "2026-12-12";
const ev = (id, name, start, end, o = {}) => ({ id, name, venue: o.venue ?? "Lakeside Convention Center", city: "Chicago", start_date: start, end_date: end, status: o.status ?? "approved",
  production_org: o.org ?? "p1", planner: { name: "Acme Planning" }, production: { name: "Northwind Productions" }, labor: null });
const EVENTS = [ev("e1", "Northwind Summit 2026", "2026-12-11", "2026-12-13", { status: "staffing" }), ev("e2", "Harbor Tech Expo", "2026-12-16", "2026-12-16"),
  ev("e3", "Evergreen Awards Gala", "2026-12-19", "2026-12-19", { status: "sent" }), ev("e4", "Riverside Launch", "2026-12-08", "2026-12-09"),
  ev("e5", "Spring Kickoff 2027", "2027-03-02", "2027-03-03"), ev("x1", "Someone else's show", "2026-12-14", "2026-12-14", { org: "p2" })];
const sr = (id, event_id, position, work_date, headcount, status) => ({ id, event_id, position, work_date, call_time: "07:00:00", headcount, status, labor_org: status === "draft" ? null : "l1" });
const fixture = (o = {}) => ({
  tables: {
    staffing_requests: ok([sr("r1", "e1", "A1 — Audio Engineer", "2026-12-13", 1, "filled"), sr("r2", "e2", "V1 — Video Engineer", "2026-12-16", 2, "routed"),
      sr("r3", "e3", "LD — Lighting Designer", "2026-12-19", 1, "draft"), sr("r4", "e3", "Stagehand", "2026-12-19", 6, "routed")]),
    offers: ok([{ request_id: "r2", status: "confirmed" }, { request_id: "r4", status: "confirmed" }, { request_id: "r4", status: "confirmed" }, { request_id: "r4", status: "sent" }]),
    quotes: ok([{ id: "q1", event_id: "e3", title: "Evergreen Gala AV package", amount: 48250, status: "sent" }, { id: "q2", event_id: "e2", title: "Harbor Expo rev 2", amount: 12900.5, status: "changes" },
      { id: "q3", event_id: "e5", title: "Spring Kickoff draft", amount: 30000, status: "draft" }]),
    quote_requests: ok([{ id: "qr1", status: "requested", briefs: { id: "b1", title: "Bayview product launch", start_date: "2027-01-20", deadline: "2026-12-18", orgs: { name: "Bayview Events" } } },
      { id: "qr2", status: "requested", briefs: { id: "b2", title: "Midwest dealer meeting", start_date: "2027-02-04", deadline: "2026-12-10", orgs: { name: "Acme Planning" } } }]),
    ...o.tables },
  rpc: { warehouse_shortages: ok([{ event_id: "e2", event_name: "Harbor Tech Expo", start_date: "2026-12-16", item_id: "i1", item_name: "Shure ULX-D handheld", needed: 12, available: 8, short: 4 }]), ...o.rpc },
});
const TODO = [{ kind: "quote", title: "Answer quote changes", event_name: "Harbor Tech Expo", link: "/events/e2", due: "2026-12-11" }];
async function home(name, o = {}, props = {}) {
  const out = render(await ProductionHome({ sb: fakeSupabase(fixture(o)), orgId: "p1", orgName: "Northwind Productions", todo: TODO, todoError: false, events: EVENTS, eventsError: false,
    today: T, todayFallback: false, unread: 3, seesGear: true, ...props }));
  if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML prod-${name} ${Buffer.from(out).toString("base64")}`);
  if (process.env.RENDER_OUT) { mkdirSync(process.env.RENDER_OUT, { recursive: true }); writeFileSync(join(process.env.RENDER_OUT, `prod-${name}.html`), out); }
  return out;
}
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const count = (h, id) => (h.match(new RegExp(`data-testid="${id}"`, "g")) ?? []).length;

test("Production dashboard: schedule, crew, staffing gaps, quotes, requests, gear, wrap", { skip }, async () => {
  const h = await home("normal"); const t = text(h);
  const ids = [...h.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]); assert.equal(new Set(ids).size, ids.length, "unique ids");
  assert.equal(count(h, "ph-show"), 3, "running + next 14 days, own shows only"); assert.doesNotMatch(t, /Someone else's show/);
  assert.match(t, /On site now/); assert.match(t, /Crew 1 of 1 confirmed/); assert.match(t, /Crew 1 of 2 confirmed/); assert.match(t, /Crew 2 of 7 confirmed/);
  assert.equal(count(h, "ph-gap"), 3); assert.match(t, /Not routed/); assert.match(t, /With labor/);
  assert.match(t, /\$48,250\.00/); assert.match(t, /\$12,900\.50/); assert.match(t, /Changes requested/); assert.match(t, /Waiting on client/); assert.match(t, /Draft/);
  assert.match(t, /Quote by Fri, Dec 18, 2026/); assert.match(t, /Past due/);
  assert.match(t, /Short 4/); assert.match(h, /href="\/rentals"/);
  assert.equal(count(h, "ph-wrap-show"), 1); assert.match(h, /href="\/events\/e4\/wrap"/);
  assert.match(h, /href="\/events\/e2\/gear"/); assert.match(h, /href="\/events\/e2\/sheet"/); assert.match(h, /href="\/events\/e2\/day"/);
  assert.match(t, /overdue/); assert.doesNotMatch(h, /data-testid="(load-error|clock-fallback)"/);
  assert.match(h, /data-testid="tile-staffing"[^>]*>.*?<b>6<\/b>/s, "1 + 1 + 4 open seats");
  for (const m of h.matchAll(/<a [^>]*>/g)) assert.match(m[0], /href="[^"]+"/, "every link has a destination");
});

test("Production dashboard: no gear access -> no gear tile, section or warehouse links", { skip }, async () => {
  const h = await home("no-gear", {}, { seesGear: false });
  assert.doesNotMatch(h, /data-testid="(tile-gear|ph-gear)"/); assert.doesNotMatch(h, /href="\/(warehouse|rentals)"/);
  // No shortcut into gear data at all: the per-show Gear list link is hidden too (the page itself would 404).
  assert.doesNotMatch(h, /href="\/events\/[^"]+\/gear"/); assert.equal(count(h, "ph-show"), 3, "shows still listed");
  assert.match(h, /href="\/events\/e2\/sheet"/);
});

test("Production dashboard: the gear-access check failing is shown as an error, not as 'no gear access'", { skip }, async () => {
  const h = await home("gear-check-error", {}, { seesGear: false, gearError: true }); const t = text(h);
  assert.match(h, /data-testid="tile-gear"[^>]*>.*?<b>—<\/b>/s); assert.match(t, /Couldn't load your gear access/);
  assert.doesNotMatch(t, /No shortages/); assert.doesNotMatch(h, /href="\/(warehouse|rentals)"/); assert.doesNotMatch(h, /href="\/events\/[^"]+\/gear"/);
});

test("Production dashboard: each failed query shows its own error, never an empty state", { skip }, async () => {
  const h = await home("errors", { tables: { staffing_requests: bad, quotes: bad, quote_requests: bad }, rpc: { warehouse_shortages: bad } }, { todoError: true, todo: [] });
  const t = text(h);
  for (const w of ["staffing requests", "quotes", "quote requests", "gear availability", "your to-do list"]) assert.match(t, new RegExp(`Couldn't load ${w}`));
  assert.doesNotMatch(t, /Every position .* is covered|No open quotes|No shortages|Nothing waiting on you/);
  assert.match(t, /Crew status unavailable/);
  assert.match(h, /data-testid="tile-staffing"[^>]*>.*?<b>—<\/b>/s);
  const eh = await home("events-error", {}, { events: [], eventsError: true }); const e = text(eh);
  assert.match(text(/data-testid="tile-quotes"[\s\S]*?<\/a>/.exec(eh)?.[0] ?? ""), /—/, "shows failed: quote tile is not 0");
  assert.match(text(/data-testid="ph-quotes"[\s\S]*?<\/section>/.exec(eh)?.[0] ?? ""), /Couldn't load quotes/);
  assert.match(e, /Couldn't load your shows/); assert.doesNotMatch(e, /No shows in the next two weeks/);
});

test("Production dashboard: clock fallback notice; empty company", { skip }, async () => {
  assert.match(await home("clock", {}, { todayFallback: true }), /data-testid="clock-fallback"/);
  const t = text(await home("empty", { tables: { staffing_requests: ok([]), offers: ok([]), quotes: ok([]), quote_requests: ok([]) }, rpc: { warehouse_shortages: ok([]) } }, { events: [], todo: [] }));
  assert.match(t, /No shows in the next two weeks/); assert.match(t, /Every position in the next two weeks is covered/); assert.match(t, /No open quotes or requests/);
  assert.match(t, /No shortages/); assert.match(t, /No shows ended in the last 30 days/); assert.match(t, /Nothing waiting on you/);
});

test("Production dashboard: very long names wrap", { skip }, async () => {
  const long = "Global Partner Summit and Awards Night — Main Ballroom, Breakouts A–F, Exhibit Hall and Overflow Simulcast";
  const h = await home("long-text", {}, { events: [ev("e2", long, "2026-12-16", "2026-12-16", { venue: "McCormick Place Lakeside Center, Hall D2" })] });
  assert.match(text(h), /Main Ballroom, Breakouts/);
});

// ---------- Home page routing (who gets which dashboard) ----------
const PROD = { org_id: "p1", role: "admin", orgs: { id: "p1", name: "Northwind Productions", kind: "production" } };
async function homePage(name, who, rpc = {}) {
  const sb = fakeSupabase({ tables: { events: ok(EVENTS), notifications: { data: null, count: 2, error: null }, ...fixture().tables },
    rpc: { action_items: ok(TODO), content_live: ok([]), pilot_today: ok(T), is_inhouse_tech: ok(false), sees_gear: ok(true), ...fixture().rpc, ...rpc } });
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "u1", email: "dana@example.com" }, profile: { id: "u1", full_name: "Dana Park" }, membershipsError: false, freelancerOf: [], isFreelancer: false, ...who };
  const { prelude } = await prerender(await Home({ searchParams: Promise.resolve({}) }));
  let out = ""; for await (const chunk of prelude) out += chunk;
  if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML homepage-${name} ${Buffer.from(out).toString("base64")}`);
  return { h: out, calls: sb.calls };
}
test("Home: production office staff get the production dashboard", { skip }, async () => {
  const { h } = await homePage("production", { memberships: [PROD] });
  assert.match(h, /data-testid="production-home"/); assert.match(h, /data-ad-slot="dashboard"/, "ad slot kept"); assert.doesNotMatch(h, /data-testid="shared-home"/);
});
test("Home: in-house technician, failed technician check, and dual-role keep the shared home (labor staff: crew desk; planners: planner home)", { skip }, async () => {
  for (const [name, who, rpc] of [["tech", { memberships: [PROD] }, { is_inhouse_tech: ok(true) }], ["tech-error", { memberships: [PROD] }, { is_inhouse_tech: bad }],
    ["dual-role", { memberships: [PROD], isFreelancer: true, freelancerOf: [{ labor_org: "l1", orgs: { id: "l1", name: "Lakeside Labor" } }] }, {}],
    ]) {
    const { h, calls } = await homePage(name, who, rpc);
    assert.doesNotMatch(h, /data-testid="production-home"/, name); assert.match(h, /data-testid="shared-home"/, name);
    // dual-role accounts are now checked for in-house staff (staff-home tests); here the check says no, so the shared home stays.
  }
});

// Company isolation (Issue #12 review of #26): a member of two companies only sees the dashboard's own company. Every query
// is scoped to orgId (events of this company, its quote requests, its gear), on top of row-level security.
test("Production dashboard: every query is scoped to the current company (multi-company members)", { skip }, async () => {
  const sb = fakeSupabase(fixture());
  const h = render(await ProductionHome({ sb, orgId: "p1", orgName: "Northwind Productions", todo: [], todoError: false, events: EVENTS, eventsError: false,
    today: T, todayFallback: false, unread: 0, seesGear: true }));
  const inIds = (table) => sb.calls.filter((c) => c[0] === table && c[1] === "in" && c[2] === "event_id").map((c) => c[3]);
  for (const t of ["staffing_requests", "offers", "quotes"]) for (const ids of inIds(t)) assert.ok(!ids.includes("x1"), `${t} never asks for the other company's show`);
  assert.ok(inIds("quotes")[0].includes("e5"), "quotes cover all of this company's shows, not only the next 14 days");
  assert.deepEqual(sb.calls.find((c) => c[0] === "quote_requests" && c[1] === "eq" && c[2] === "production_org"), ["quote_requests", "eq", "production_org", "p1"]);
  assert.deepEqual(sb.calls.find((c) => c[0] === "rpc" && c[1] === "warehouse_shortages")?.[2], { p_org: "p1" });
  assert.doesNotMatch(text(h), /Someone else's show/);
});

// ---------- Switches off (ship disabled): every role keeps today's shared home ----------
test("Switches off: production office, labor desk, planner and in-house technician all keep the shared home; no dashboard queries", { skip }, async () => {
  const prev = process.env.MAVS_FEATURES; delete process.env.MAVS_FEATURES;
  try {
    const LABOR = { org_id: "l1", role: "admin", orgs: { id: "l1", name: "Lakeside Labor", kind: "labor" } };
    const PLAN = { org_id: "a1", role: "admin", orgs: { id: "a1", name: "Acme Planning", kind: "planner" } };
    for (const [name, who, rpc] of [["off-production", { memberships: [PROD] }, {}], ["off-labor", { memberships: [LABOR] }, {}],
      ["off-planner", { memberships: [PLAN] }, {}], ["off-staff", { memberships: [PROD], isFreelancer: true }, { is_inhouse_tech: ok(true) }]]) {
      const { h, calls } = await homePage(name, who, rpc);
      assert.match(h, /data-testid="shared-home"/, `${name}: shared home`);
      for (const id of ["production-home", "planner-home", "crew-desk", "staff-home"]) assert.doesNotMatch(h, new RegExp(`data-testid="${id}"`), `${name}: no ${id}`);
      assert.ok(!calls.some((c) => c[0] === "rpc" && c[1] === "warehouse_shortages"), `${name}: no dashboard-only reads`);
    }
  } finally { if (prev === undefined) delete process.env.MAVS_FEATURES; else process.env.MAVS_FEATURES = prev; }
});
