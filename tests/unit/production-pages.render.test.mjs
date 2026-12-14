// Production Company Experience phase 2: renders the REAL production pages (quote requests, warehouse, rentals, staff
// roster, team, billing, and the show's gear list, wrap, day-of and money pages) with React's streaming renderer and a
// fake Supabase client. Checks the production scope (<main class="pd">, company colors) is set only for production
// staff, and that a failed query shows an error instead of an empty state or a misleading action.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeSupabase } from "./support/fake-supabase.mjs";

const P = {};
let prerender, loadError = null;
try {
  ({ prerenderToNodeStream: prerender } = await import("react-dom/static"));
  for (const [k, f] of Object.entries({ requests: "requests", warehouse: "warehouse", rentals: "rentals", crew: "crew", team: "team", billing: "billing",
    gear: "events/[id]/gear", wrap: "events/[id]/wrap", day: "events/[id]/day", money: "events/[id]/money" }))
    P[k] = (await import(`../../src/app/${f}/page.tsx`)).default;
} catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;

const ok = (data) => ({ data, error: null });
const bad = { data: null, error: { message: "permission denied" } };
const EV = "11111111-2222-3333-4444-555555555555";
const PROD = { memberships: [{ org_id: "p1", role: "admin", orgs: { id: "p1", name: "Northwind Productions", kind: "production" } }], isFreelancer: false, freelancerOf: [] };
const PLAN = { memberships: [{ org_id: "a1", role: "admin", orgs: { id: "a1", name: "Acme Planning", kind: "planner" } }], isFreelancer: false, freelancerOf: [] };
const LAB = { memberships: [{ org_id: "l1", role: "admin", orgs: { id: "l1", name: "Lakeside Labor", kind: "labor" } }], isFreelancer: false, freelancerOf: [] };
let seq = 0;
async function page(Page, fx, { sp = {}, who = PROD, params = { id: EV } } = {}) {
  const sb = fakeSupabase(fx);
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "u1", email: "dana@example.com" }, profile: { id: "u1", full_name: "Dana Park" }, membershipsError: false, ...who };
  const { prelude } = await prerender(await Page({ searchParams: Promise.resolve(sp), params: Promise.resolve(params) }));
  let h = ""; for await (const c of prelude) h += c;
  if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML ${who === PROD ? "prod" : "role"}page-${String(++seq).padStart(2, "0")} ${Buffer.from(h).toString("base64")}`);
  return h;
}
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const PD = /<main[^>]*class="pd"/;
const errs = (h) => (h.match(/data-testid="load-error"/g) ?? []).length;
const ev = ok({ id: EV, name: "Harbor Tech Expo", venue: "Pier 9", city: "Seattle", start_date: "2026-12-16", end_date: "2026-12-16", production_org: "p1" });
const gearRpc = { sees_gear: ok(true), is_warehouse: ok(true), pilot_today: ok("2026-12-12"), gear_availability: ok([]), event_role: ok("production"), is_inhouse_tech: ok(false) };

test("Quote requests: production gets the pd scope; a failed load is an error, not 'No quote requests yet'", { skip }, async () => {
  const h = await page(P.requests, { tables: { quote_requests: ok([]), orgs: ok({ listed: true, services: [], coverage: null, blurb: null }) } });
  assert.match(h, PD); assert.match(text(h), /No quote requests yet/);
  const e = text(await page(P.requests, { tables: { quote_requests: bad, orgs: ok({ listed: true }) } }));
  assert.match(e, /Couldn't load quote requests/); assert.doesNotMatch(e, /No quote requests yet/);
});
test("Quote requests for a planner: company styles (planner office); planner content and load error", { skip }, async () => {
  const h = await page(P.requests, { tables: { briefs: ok([]) } }, { who: PLAN });
  assert.match(h, PD); assert.match(text(h), /No requests yet/);
  const dual = await page(P.requests, { tables: { briefs: ok([]) } }, { who: { ...PLAN, isFreelancer: true, freelancerOf: [{ labor_org: "l1", orgs: { id: "l1", name: "Lakeside Labor" } }] } });
  assert.doesNotMatch(dual, PD, "dual-role accounts keep the unstyled view (workspace proposal)");
  assert.match(text(await page(P.requests, { tables: { briefs: bad } }, { who: PLAN })), /Couldn't load your requests/);
});
const whFx = (o = {}) => ({ tables: { av_departments: ok([]), inventory_items: ok([]), kits: ok([]), kit_matches: ok([]), events: ok([]), ...o.tables }, rpc: { ...gearRpc, warehouse_shortages: ok([]), ...o.rpc } });
test("Warehouse: inventory, kits and shortages each show their own load error", { skip }, async () => {
  assert.match(await page(P.warehouse, whFx()), PD);
  const inv = text(await page(P.warehouse, whFx({ tables: { inventory_items: bad } })));
  assert.match(inv, /Couldn't load inventory/); assert.doesNotMatch(inv, /No items yet/);
  const kits = text(await page(P.warehouse, whFx({ tables: { kits: bad } }), { sp: { tab: "kits" } }));
  assert.match(kits, /Couldn't load kits/); assert.doesNotMatch(kits, /No kits yet/);
  const sh = await page(P.warehouse, whFx({ rpc: { warehouse_shortages: bad } }), { sp: { tab: "short" } });
  assert.match(text(sh), /Couldn't check shortages/); assert.doesNotMatch(sh, /permission denied/, "raw database errors are not shown");
});
const rentFx = (o = {}) => ({ tables: { orgs: ok({ rents_gear: true, rental_note: null }), rental_requests: ok([]), rental_offers: ok([]), ...o.tables }, rpc: { ...gearRpc, rental_vendors: ok([]), ...o.rpc } });
test("Rentals: sent, received and vendor lists show errors instead of empty states", { skip }, async () => {
  const sent = text(await page(P.rentals, rentFx({ tables: { rental_requests: bad } })));
  assert.match(sent, /Couldn't load your rental requests/); assert.doesNotMatch(sent, /No rental requests yet\. When a show is short/);
  const recv = text(await page(P.rentals, rentFx({ tables: { rental_offers: bad } }), { sp: { tab: "received" } }));
  assert.match(recv, /Couldn't load rental requests you received/);
  const h = await page(P.rentals, rentFx()); assert.match(h, PD);
});
test("Staff roster (production) and crew roster (labor provider): company styles; errors shown", { skip }, async () => {
  const c = await page(P.crew, { tables: { memberships: bad, profiles: ok([]) } });
  assert.match(c, PD); assert.match(text(c), /Couldn't load staff/); assert.doesNotMatch(text(c), /No staff match/);
  const lab = await page(P.crew, { tables: { memberships: ok([]), profiles: ok([]) }, rpc: { labor_crew: bad } }, { who: LAB });
  assert.match(lab, PD); assert.match(text(lab), /Couldn't load your crew list/); assert.doesNotMatch(text(lab), /No freelancers on your crew list yet/);
  const t = text(await page(P.team, { tables: { pilot_invites: bad, memberships: bad, labor_roster: ok([]), signup_requests: ok([]), profiles: ok([]) } }));
  assert.match(t, /Couldn't load invites/); assert.match(t, /Couldn't load members/); assert.doesNotMatch(t, /No invites yet/);
});
test("Billing: invoices error instead of 'No invoices yet'", { skip }, async () => {
  const t = text(await page(P.billing, { tables: { invoices: bad }, rpc: { handles_crew: ok(false), is_labor_coordinator: ok(false) } }));
  assert.match(t, /Couldn't load invoices/); assert.doesNotMatch(t, /No invoices yet\. Production companies/);
});
test("Gear list: failed sections never show 'No gear sections yet'", { skip }, async () => {
  const fx = { tables: { events: ev, event_gear: ok(null), gear_sections: bad, gear_lines: ok([]), inventory_items: ok([]), kits: ok([]), quotes: ok([]), rental_requests: ok([]) }, rpc: gearRpc };
  const h = await page(P.gear, fx);
  assert.match(h, PD); assert.match(text(h), /Couldn't load this gear list/); assert.doesNotMatch(h, /data-testid="gear-empty"/);
});
test("Wrap: failed gear lines never claim 'All gear is checked in'", { skip }, async () => {
  const h = await page(P.wrap, { tables: { events: ev, gear_sections: ok([]), gear_lines: bad, inventory_items: ok([]), rental_requests: ok([]) }, rpc: gearRpc });
  assert.match(text(h), /Couldn't load the gear to check in/); assert.doesNotMatch(h, /data-testid="wrap-done"/);
  assert.match(h, /data-testid="wrap-out">—</, "no '0 units still out' on a failed load");
});
test("Day-of: failed roster never shows 'No crew booked'", { skip }, async () => {
  const h = await page(P.day, { tables: { events: ev, staffing_requests: ok([]), event_gear: ok(null), offers: ok([]), gear_sections: ok([]), gear_lines: ok([]), rental_requests: ok([]) },
    rpc: { ...gearRpc, event_roster: bad, checkin_scopes: ok([]), event_crew_contacts: ok([]) } });
  assert.match(h, PD); assert.match(text(h), /Couldn't load the crew for this day/); assert.doesNotMatch(text(h), /No crew booked for this day/);
});
test("Money: failed quotes show an error and hide the new-quote builder (no duplicate quotes)", { skip }, async () => {
  const h = await page(P.money, { tables: { events: ok({ name: "Harbor Tech Expo", start_date: "2026-12-16", end_date: "2026-12-16" }), quotes: bad, invoices: ok([]), quote_revisions: ok([]), change_requests: ok([]) },
    rpc: { event_role: ok("production"), event_money: ok([]) } });
  assert.match(text(h), /Couldn't load quotes/); assert.doesNotMatch(h, /data-testid="new-quote"/); assert.doesNotMatch(text(h), /No quote yet/);
});

// ---------- Labor provider pages ----------
let LP = {}; if (!loadError) { LP.gigs = (await import("../../src/app/gigs/page.tsx")).default; LP.schedule = (await import("../../src/app/schedule/page.tsx")).default; }
test("Labor provider: Gigs load error instead of 'No gigs posted yet'; company styles", { skip }, async () => {
  const h = await page(LP.gigs, { tables: { gigs: bad } }, { who: LAB });
  assert.match(h, PD); assert.match(text(h), /Couldn't load your gigs/); assert.doesNotMatch(text(h), /No gigs posted yet/);
});
test("Crew Schedule: shows fail -> error, not 'Nothing on the schedule'; a failed roster is flagged", { skip }, async () => {
  const e = text(await page(LP.schedule, { tables: { events: bad }, rpc: { pilot_today: ok("2026-12-12") } }, { who: LAB, sp: { mode: "crew", v: "agenda" } }));
  assert.match(e, /Couldn't load your shows/); assert.doesNotMatch(e, /Nothing on the schedule yet/);
  const r = await page(LP.schedule, { tables: { events: ok([{ id: "e1", name: "Harbor Tech Expo", venue: "Pier 9", city: "Seattle", start_date: "2026-12-16", end_date: "2026-12-16", status: "staffing" }]) },
    rpc: { pilot_today: ok("2026-12-12"), event_roster: bad } }, { who: LAB, sp: { mode: "crew", v: "agenda" } });
  assert.match(r, /data-testid="roster-error"/);
});
test("Billing (labor provider): crew invoices error instead of 'No crew invoices yet'", { skip }, async () => {
  const t = text(await page(P.billing, { tables: { invoices: ok([]), crew_invoices: bad }, rpc: { handles_crew: ok(true), is_labor_coordinator: ok(false) } }, { who: LAB }));
  assert.match(t, /Couldn't load crew invoices/); assert.doesNotMatch(t, /No crew invoices yet/);
});

// ---------- Show page (shared by every role): staffing, offers, hours, roster, files, activity ----------
let EVP = null; if (!loadError) EVP = (await import("../../src/app/events/[id]/page.tsx")).default;
const evRow = ok({ id: EV, name: "Harbor Tech Expo", venue: "Pier 9", city: "Seattle", start_date: "2026-12-16", end_date: "2026-12-16", status: "staffing", labor_org: null, production_org: "p1",
  planner: { name: "Acme Planning" }, production: { name: "Northwind Productions" }, labor: null });
const evFx = (o = {}) => ({ tables: { events: evRow, memberships: ok({ role: "admin", department: null }), quotes: ok([]), staffing_requests: ok([]), offers: ok([]), worked_hours: ok([]), event_files: ok([]),
  labor_roster: ok([]), activity: ok([]), av_skills: ok([]), av_certifications: ok([]), av_departments: ok([]), av_positions: ok([]), change_requests: ok([]), gigs: ok([]), ...o.tables },
  rpc: { event_role: ok("production"), event_roster: ok([]), event_crew_contacts: ok([]), labor_companies: ok([]), is_inhouse_tech: ok(false), remember_notes: ok([]), pilot_today: ok("2026-12-12"), ...o.rpc } });
test("Show page: failed offers or positions never show an empty or crew-less staffing list; raw errors hidden", { skip }, async () => {
  const h = await page(EVP, evFx({ tables: { offers: bad, quotes: bad, event_files: bad, activity: bad }, rpc: { event_roster: bad } }));
  const t = text(h);
  assert.match(h, PD); assert.match(t, /Couldn't load staffing\. Positions and offers can't be changed until it loads/);
  assert.doesNotMatch(t, /No positions yet/); assert.doesNotMatch(t, /No files yet|No crew confirmed yet/);
  assert.match(t, /Couldn't load the quote/); assert.match(t, /Couldn't load the show roster/); assert.match(t, /Couldn't load files/); assert.match(t, /Couldn't load activity/);
  assert.doesNotMatch(h, /permission denied/, "no raw database messages");
  const ok2 = text(await page(EVP, evFx()));
  assert.match(ok2, /No positions yet/); assert.doesNotMatch(ok2, /Couldn't load/);
});

// Direct URLs into gear data (Issue #12 review of #26): without sees_gear for the show's production company, the gear list
// is Not Found, wrap goes back to the show, and Warehouse / Rentals go home. The database enforces the same rule: every
// company gear table's select policy and warehouse_shortages() require sees_gear (checked on the pilot 2026-12-14).
const blocked = async (Page, fx, o) => { try { await page(Page, fx, o); return "rendered"; } catch (e) { return String(e.message); } };
test("Gear access: direct URLs to gear list, wrap, warehouse and rentals are blocked without sees_gear", { skip }, async () => {
  const noGear = { ...gearRpc, sees_gear: ok(false) };
  const g = await blocked(P.gear, { tables: { events: ev }, rpc: noGear });
  assert.match(g, /notFound\(\)/, "gear list: Not Found");
  const w = await blocked(P.wrap, { tables: { events: ev }, rpc: noGear });
  assert.match(w, new RegExp(`redirect\\(/events/${EV}\\)`), "wrap: back to the show");
  const wh = await blocked(P.warehouse, whFx({ rpc: { sees_gear: ok(false) } }));
  assert.match(wh, /redirect\(\/\)/, "warehouse: home");
  const r = await blocked(P.rentals, { tables: { orgs: ok({ rents_gear: false }) }, rpc: { ...gearRpc, sees_gear: ok(false) } });
  assert.match(r, /redirect\(\/\)/, "rentals: home");
  // A failing access check is treated as no access (fail closed), never as access.
  const ge = await blocked(P.gear, { tables: { events: ev }, rpc: { ...gearRpc, sees_gear: bad } });
  assert.match(ge, /notFound\(\)/, "gear list: check error -> Not Found");
});
