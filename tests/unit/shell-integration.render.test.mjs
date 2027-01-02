// Renders the home page inside the REAL Shell (menu, top bar, mobile menu, bell) for the crew desk and production roles,
// to check the dashboards integrate with actual navigation: the menu each role gets, the active Home item, Feature
// Management hiding items, and the page scope class on <main>. Data from a fake Supabase client.
(await import("node:module")).register("./shell-support/hooks.mjs", import.meta.url);
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeSupabase } from "./support/fake-supabase.mjs";
// The role dashboards ship disabled; these tests cover them switched on (experience-switches.render.test.mjs covers off).
process.env.MAVS_FEATURES = "production_home,crew_desk_home,planner_home,staff_home";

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
async function home(who, { rpc = {}, dept = null, plan = null } = {}) {
  const sb = fakeSupabase({ tables: { events: ok([]), notifications: { data: null, count: 0, error: null }, staffing_requests: ok([]), offers: ok([]), worked_hours: ok([]), gigs: ok([]),
    sandbox_plans: ok(plan), crew_invoices: ok([]), labor_roster: { data: null, count: 3, error: null }, quotes: ok([]), quote_requests: ok([]), memberships: ok({ department: dept }), profiles: ok({ role_title: "Crew coordinator" }), user_positions: ok(null) },
    rpc: { action_items: ok([]), content_live: ok([]), pilot_today: ok(T), is_inhouse_tech: ok(false), sees_gear: ok(false), handles_crew: ok(true), my_features_off: ok([]), my_admin: ok([]), ...rpc } });
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "u1", email: "kim@example.com" }, profile: { id: "u1", full_name: "Kim Lee" }, membershipsError: false, freelancerOf: [], isFreelancer: false, ...who };
  const { prelude } = await prerender(await Home({ searchParams: Promise.resolve({}) }));
  let h = ""; for await (const c of prelude) h += c;
  if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML shell-${who.memberships[0]?.orgs.kind ?? "freelancer"}-${dept ?? "none"}-${Object.keys(rpc).join("_") || "base"} ${Buffer.from(h).toString("base64")}`);
  return h;
}
const nav = (h) => [...(/<nav class="nav">(.*?)<\/nav>/s.exec(h)?.[1] ?? "").matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]);
const navHtml = (h) => /<nav class="nav">(.*?)<\/nav>/s.exec(h)?.[1] ?? "";
// Freelancers and in-house technicians get no schedule entry in the sidebar (or the phone menu, built from the same
// list), but their dashboard keeps its calendar link.
function noScheduleInMenu(h, who) {
  const items = nav(h);
  assert.ok(!items.some((r) => r.startsWith("/schedule")), `${who} menu has no schedule entry`);
  assert.doesNotMatch(navHtml(h), /Schedule/, `${who} menu shows neither My Schedule nor Crew Schedule`);
  assert.doesNotMatch(h, /My Schedule/, `${who} page has no My Schedule link, including the phone menu`);
  assert.match(h, /<a [^>]*href="\/calendar"[^>]*>Calendar<\/a>/, `${who} dashboard keeps its calendar link`);
}

test("Real Shell + crew desk (labor provider): crew menu, Home active, desk inside main", { skip }, async () => {
  const h = await home({ memberships: [org("labor", "L")] });
  const items = nav(h);
  for (const r of ["/", "/crew", "/gigs", "/schedule", "/billing", "/find"]) assert.ok(items.includes(r), `menu has ${r}`);
  assert.ok(!items.includes("/warehouse") && !items.includes("/requests"), "no production-only items");
  assert.match(h, /<a [^>]*href="\/"[^>]*aria-current="page"|<a [^>]*aria-current="page"[^>]*href="\/"/); assert.match(h, /<main[^>]*>.*data-testid="crew-desk"/s);
  assert.match(h, />Crew Roster</); assert.match(h, /Crew Schedule/);
  assert.match(navHtml(h), /href="\/schedule"[^>]*>.*?Crew Schedule/s, "office teams keep Crew Schedule in the menu");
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
  assert.ok(nav(h).includes("/schedule?mode=crew"), "production retains its crew schedule");
  assert.match(navHtml(h), /href="\/schedule\?mode=crew"[^>]*>.*?Crew Schedule/s, "labelled Crew Schedule");
});
test("Real Shell + planner home: planner menu, no crew or warehouse items", { skip }, async () => {
  const h = await home({ memberships: [{ org_id: "A", role: "admin", orgs: { id: "A", name: "Acme Planning", kind: "planner" } }] }, { rpc: {} });
  const items = nav(h);
  assert.match(h, /data-testid="planner-home"/);
  for (const r of ["/", "/find-av", "/requests", "/billing"]) assert.ok(items.includes(r), `menu has ${r}`);
  for (const r of ["/crew", "/gigs", "/warehouse", "/rentals", "/find", "/invoices", "/schedule"]) assert.ok(!items.includes(r), `menu has no ${r}`);
});
const roster = [{ labor_org: "P", orgs: { id: "P", name: "Northwind Productions" } }];
test("Real Shell + in-house technician: staff dashboard, no schedule in the menu, no office-only menu items", { skip }, async () => {
  const h = await home({ memberships: [org("production", "P")], isFreelancer: true, freelancerOf: roster }, { rpc: { is_inhouse_tech: ok(true), quiz_overview: ok([]), pro_my_slug: ok(null) } });
  const items = nav(h);
  assert.match(h, /data-testid="staff-home"/);
  for (const r of ["/requests", "/crew", "/find", "/billing", "/evaluations", "/warehouse"]) assert.ok(!items.includes(r), `technician menu has no ${r}`);
  assert.ok(items.includes("/"), "technician menu has /"); assert.ok(!items.includes("/notifications"), "notifications are on the Dashboard, not in the menu");
  assert.ok(!items.includes("/profile")); assert.match(h, /href="\/profile" class="who-link"/); assert.doesNotMatch(h, /side-user/, "no user info in the sidebar");
  noScheduleInMenu(h, "technician");
});
test("Real Shell + independent freelancer: freelancer menu (gigs, invoices), no company items", { skip }, async () => {
  const h = await home({ memberships: [], isFreelancer: true, freelancerOf: [{ labor_org: "L", orgs: { id: "L", name: "Lakeside Labor" } }] }, { rpc: { quiz_overview: ok([]), pro_my_slug: ok(null) } });
  const items = nav(h);
  assert.match(h, /data-testid="freelancer-home"/);
  for (const r of ["/gigs", "/invoices"]) assert.ok(items.includes(r), `freelancer menu has ${r}`);
  for (const r of ["/billing", "/crew", "/requests", "/team"]) assert.ok(!items.includes(r), `freelancer menu has no ${r}`);
  noScheduleInMenu(h, "freelancer");
});
test("Real Shell: a failed technician check leaves the company menu unchanged", { skip }, async () => {
  const h = await home({ memberships: [org("production", "P")], isFreelancer: true, freelancerOf: roster }, { rpc: { is_inhouse_tech: { data: null, error: { message: "x" } } } });
  assert.ok(nav(h).includes("/crew"));
});
test("The schedule route stays in place for dashboard and office links", async () => {
  const { existsSync } = await import("node:fs");
  assert.ok(existsSync(new URL("../../src/app/schedule/page.tsx", import.meta.url)), "src/app/schedule/page.tsx exists");
});

test("phones: the month calendar comes before notifications on every dashboard; one calendar shows at a time", { skip }, async () => {
  const pages = [await home({ memberships: [org("labor", "L")] }), await home({ memberships: [org("production", "P")] }), await home({ memberships: [org("production", "P")] }, { dept: "labor" }),
    await home({ memberships: [{ org_id: "A", role: "admin", orgs: { id: "A", name: "Acme Planning", kind: "planner" } }] }),
    await home({ memberships: [], isFreelancer: true, freelancerOf: roster }), await home({ memberships: [org("labor", "L")], isFreelancer: true, freelancerOf: roster })];
  for (const h of pages) {
    const cal = h.search(/data-testid="(ph-calendar-phone|mini-calendar-mobile)"/), n = h.indexOf('data-testid="dashboard-notifications"');
    assert.ok(cal > 0 && n > cal); assert.equal(h.match(/href="\/calendar"[^>]*>Calendar</g).length, 2, "both small calendars link to the full one"); assert.equal(h.match(/data-testid="dashboard-notifications"/g).length, 1);
    const ids = [...h.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]); assert.equal(new Set(ids).size, ids.length, "ids are unique");
  }
});

test("Basic omits technician links; Pro groups them in the sidebar", { skip }, async () => {
  const prior = process.env.MAVS_FEATURES;
  const freelancer = { memberships: [], isFreelancer: true, freelancerOf: roster };
  try {
    for (const flags of ["", "workstations", "workstations,menu_organizer"]) {
      process.env.MAVS_FEATURES = flags;
      const basic = await home(freelancer, { plan: { plan: "free_basic", status: "active" }, rpc: { quiz_overview: ok([]), pro_my_slug: ok(null) } });
      assert.doesNotMatch(basic, /data-testid="tmenu"/, "Basic has no bottom menu");
      const basicNav = /<nav class="nav"[^>]*>(.*?)<\/nav>/s.exec(basic)?.[1] ?? "";
      for (const href of ["/bulletin", "/tasks", "/classes", "/gigs", "/jobs", "/invoices", "/quiz"]) {
        assert.ok(!basicNav.includes(`href="${href}"`), `Basic sidebar omits ${href}`);
      }
      const pro = await home(freelancer, { plan: { plan: "free_pro", status: "active" }, rpc: { quiz_overview: ok([]), pro_my_slug: ok(null) } });
      assert.match(pro, /data-testid="tmenu"/, "Pro keeps its bottom menu");
      assert.match(pro, /data-testid="technician-group"/, "Pro sidebar groups technician links");
      const pilot = await home(freelancer, { rpc: { quiz_overview: ok([]), pro_my_slug: ok(null) } });
      assert.match(pilot, /data-testid="tmenu"/, "unselected pilot accounts keep their menu");
    }
  } finally {
    if (prior === undefined) delete process.env.MAVS_FEATURES;
    else process.env.MAVS_FEATURES = prior;
  }
});
