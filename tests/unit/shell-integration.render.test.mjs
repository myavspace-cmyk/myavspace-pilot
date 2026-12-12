// Renders the home page inside the REAL Shell (menu, top bar, mobile menu, bell) for the crew desk and production roles,
// to check the dashboards integrate with actual navigation: the menu each role gets, the active Home item, Feature
// Management hiding items, and the page scope class on <main>. Data from a fake Supabase client.
(await import("node:module")).register("./shell-support/hooks.mjs", import.meta.url);
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeSupabase } from "./support/fake-supabase.mjs";

let prerender, Home, loadError = null;
try {
  ({ prerenderToNodeStream: prerender } = await import("react-dom/static"));
  ({ default: Home } = await import("../../src/app/page.tsx"));
} catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;

const ok = (data) => ({ data, error: null });
const T = "2026-12-12";
const org = (kind, id) => ({ org_id: id, role: "member", orgs: { id, name: kind === "labor" ? "Lakeside Labor" : "Northwind Productions", kind } });
async function home(who, { rpc = {}, dept = null, tables = {} } = {}) {
  const sb = fakeSupabase({ tables: { events: ok([]), notifications: { data: null, count: 0, error: null }, staffing_requests: ok([]), offers: ok([]), worked_hours: ok([]), gigs: ok([]),
    crew_invoices: ok([]), labor_roster: { data: null, count: 3, error: null }, quotes: ok([]), quote_requests: ok([]), memberships: ok({ department: dept }), profiles: ok({ role_title: "Crew coordinator" }), user_positions: ok(null), ...tables },
    rpc: { action_items: ok([]), content_live: ok([]), pilot_today: ok(T), is_inhouse_tech: ok(false), sees_gear: ok(false), handles_crew: ok(true), my_features_off: ok([]), my_admin: ok([]), ...rpc } });
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "u1", email: "kim@example.com" }, profile: { id: "u1", full_name: "Kim Lee" }, membershipsError: false, freelancerOf: [], isFreelancer: false, ...who };
  const { prelude } = await prerender(await Home({ searchParams: Promise.resolve({}) }));
  let h = ""; for await (const c of prelude) h += c;
  if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML shell-${who.memberships[0]?.orgs.kind ?? "freelancer"}-${dept ?? "none"}-${Object.keys(rpc).join("_") || "base"} ${Buffer.from(h).toString("base64")}`);
  return h;
}
const nav = (h) => [...(/<nav class="nav">(.*?)<\/nav>/s.exec(h)?.[1] ?? "").matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]);

test("Real Shell + crew desk (labor provider): crew menu, Home active, desk inside main", { skip }, async () => {
  const h = await home({ memberships: [org("labor", "L")] });
  const items = nav(h);
  for (const r of ["/", "/crew", "/gigs", "/schedule", "/billing", "/find"]) assert.ok(items.includes(r), `menu has ${r}`);
  assert.ok(!items.includes("/warehouse") && !items.includes("/requests"), "no production-only items");
  assert.match(h, /<a [^>]*href="\/"[^>]*aria-current="page"|<a [^>]*aria-current="page"[^>]*href="\/"/); assert.match(h, /<main[^>]*>.*data-testid="crew-desk"/s);
  assert.match(h, />Crew Roster</); assert.match(h, /Crew Schedule/);
});
test("Real Shell + crew desk (production Labor department): staff menu, no Gigs", { skip }, async () => {
  const h = await home({ memberships: [org("production", "P")] }, { dept: "labor" });
  const items = nav(h);
  assert.match(h, /data-testid="crew-desk"/); assert.ok(items.includes("/crew") && items.includes("/requests"), "production menu");
  assert.ok(!items.includes("/gigs"), "Gigs is for labor providers"); assert.match(h, /Staff Roster/);
});
test("Real Shell: Feature Management hides Gigs in the menu and on the desk", { skip }, async () => {
  const h = await home({ memberships: [org("labor", "L")] }, { rpc: { my_features_off: ok(["gigs"]) } });
  assert.ok(!nav(h).includes("/gigs")); assert.doesNotMatch(h, /href="\/gigs"/);
});
test("Real Shell + production dashboard: production menu and dashboard", { skip }, async () => {
  const h = await home({ memberships: [{ ...org("production", "P"), role: "admin" }] }, { dept: "labor" });
  assert.match(h, /data-testid="production-home"/); assert.ok(nav(h).includes("/team"), "admins get Team & invites");
});
test("Real Shell + planner home: planner menu, no crew or warehouse items", { skip }, async () => {
  const h = await home({ memberships: [{ org_id: "A", role: "admin", orgs: { id: "A", name: "Acme Planning", kind: "planner" } }] }, { rpc: {} });
  const items = nav(h);
  assert.match(h, /data-testid="planner-home"/);
  for (const r of ["/", "/find-av", "/requests", "/schedule", "/billing"]) assert.ok(items.includes(r), `menu has ${r}`);
  for (const r of ["/crew", "/gigs", "/warehouse", "/rentals", "/find", "/invoices"]) assert.ok(!items.includes(r), `menu has no ${r}`);
});
const roster = [{ labor_org: "P", orgs: { id: "P", name: "Northwind Productions" } }];
test("Real Shell + in-house technician: staff dashboard, My Schedule, no office-only menu items", { skip }, async () => {
  const h = await home({ memberships: [org("production", "P")], isFreelancer: true, freelancerOf: roster }, { rpc: { is_inhouse_tech: ok(true), quiz_overview: ok([]), pro_my_slug: ok(null) } });
  const items = nav(h);
  assert.match(h, /data-testid="staff-home"/); assert.match(h, /My Schedule/);
  for (const r of ["/requests", "/crew", "/find", "/billing", "/evaluations", "/warehouse"]) assert.ok(!items.includes(r), `technician menu has no ${r}`);
  for (const r of ["/", "/schedule", "/notifications", "/profile"]) assert.ok(items.includes(r), `technician menu has ${r}`);
});
test("Real Shell + independent freelancer: freelancer menu (gigs, invoices), no company items", { skip }, async () => {
  const h = await home({ memberships: [], isFreelancer: true, freelancerOf: [{ labor_org: "L", orgs: { id: "L", name: "Lakeside Labor" } }] }, { rpc: { quiz_overview: ok([]), pro_my_slug: ok(null) } });
  const items = nav(h);
  assert.match(h, /data-testid="freelancer-home"/);
  for (const r of ["/gigs", "/invoices", "/schedule"]) assert.ok(items.includes(r), `freelancer menu has ${r}`);
  for (const r of ["/billing", "/crew", "/requests", "/team"]) assert.ok(!items.includes(r), `freelancer menu has no ${r}`);
});
test("Real Shell: a failed technician check leaves the company menu unchanged", { skip }, async () => {
  const h = await home({ memberships: [org("production", "P")], isFreelancer: true, freelancerOf: roster }, { rpc: { is_inhouse_tech: { data: null, error: { message: "x" } } } });
  assert.ok(nav(h).includes("/crew"));
});

test("Real Shell: workspace switcher only when the workspaces flag is on; failed check hides it", { skip }, async () => {
  const two = ok([{ org_id: "P", orgs: { name: "Northwind Productions" } }, { org_id: "L", orgs: { name: "Lakeside Labor" } }]);
  const on = await home({ memberships: [org("production", "P")] }, { rpc: { feature_on: ok(true) }, tables: { memberships: two }, dept: null });
  assert.match(on, /data-testid="ws-switch"/); assert.match(on, /Lakeside Labor/);
  for (const flag of [ok(false), { data: null, error: { message: "missing" } }]) {
    const off = await home({ memberships: [org("production", "P")] }, { rpc: { feature_on: flag }, tables: { memberships: two } });
    assert.doesNotMatch(off, /data-testid="ws-switch"/);
  }
});
