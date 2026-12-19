// Internal staff (in-house technicians on their company's own staff roster): renders the REAL home page and checks the
// staff dashboard (own bookings, hours, profile; no crew invoices or gig applications) and its routing.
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
const bad = { data: null, error: { message: "permission denied" } };
const T = "2026-12-12";
const offer = { id: "o1", status: "confirmed", event_id: "e1", call_time: null, hours: null, location: null, change_pending: false,
  staffing_requests: { position: "A1 — Audio Engineer", work_date: "2026-12-16", call_time: "07:00:00", hours: 10, labor_org: "c1" }, events: { name: "Harbor Tech Expo", venue: "Pier 9", city: "Seattle" }, worked_hours: null };
const elsewhere = { ...offer, id: "o2", event_id: "e2", staffing_requests: { ...offer.staffing_requests, labor_org: "other" }, events: { name: "Freelance Gala Elsewhere", venue: "X", city: "Y" } };
const org = (kind) => [{ org_id: "c1", role: "member", orgs: { id: "c1", name: kind === "labor" ? "Lakeside Labor" : "Northwind Productions", kind } }];
async function home(who, rpc = {}) {
  const calls = [];
  const sb = fakeSupabase({ tables: { events: ok([]), notifications: { data: null, count: 0, error: null }, offers: ok([offer, elsewhere]), call_changes: ok([]), crew_invoices: ok([{ id: "x", number: "CI-1", total: 99, status: "sent", created_at: "2026-12-01T00:00:00Z", paid_at: null }]),
    gig_applications: ok([]), memberships: ok({ department: null }) },
    rpc: { action_items: ok([]), content_live: ok([]), pilot_today: ok(T), is_inhouse_tech: ok(true), sees_gear: ok(false), pro_my_slug: ok(null), quiz_overview: ok([]), handles_crew: ok(false), my_features_off: ok([]), ...rpc } });
  globalThis.__TEST_SESSION__ = { supabase: sb, user: { id: "u1", email: "sam@example.com" }, profile: { id: "u1", full_name: "Sam Ortiz" }, membershipsError: false,
    freelancerOf: [{ labor_org: "c1", orgs: { id: "c1", name: "Company" } }], isFreelancer: true, ...who };
  const { prelude } = await prerender(await Home({ searchParams: Promise.resolve({}) })); let h = ""; for await (const c of prelude) h += c;
  if (process.env.GITHUB_ACTIONS) console.log(`RENDER-HTML staff-${who.memberships?.[0]?.orgs.kind ?? "x"}${who.membershipsError ? "-memerr" : ""}-${Object.keys(rpc).join("_") || "base"} ${Buffer.from(h).toString("base64")}`);
  return { h, calls: sb.calls };
}
test("In-house technician (production or labor provider): staff dashboard with own bookings; no invoices or gigs", { skip }, async () => {
  for (const kind of ["production", "labor"]) {
    const { h, calls } = await home({ memberships: org(kind) });
    assert.match(h, /data-testid="staff-home"/); assert.match(h, /data-testid="staff-note"/); assert.match(h, /Harbor Tech Expo/);
    assert.doesNotMatch(h, /Freelance Gala Elsewhere/, "only bookings with the employer");
    assert.doesNotMatch(h, /data-testid="(invoice-status|gig-applications)"/); assert.doesNotMatch(h, /CI-1/);
    assert.ok(!calls.some((c) => c[0] === "crew_invoices" || c[0] === "gig_applications"), "staff view doesn't query invoices or gigs");
    assert.doesNotMatch(h, /data-testid="(production-home|crew-desk|planner-home)"/);
  }
});
test("Not a technician, or the check fails: shared home (no staff dashboard)", { skip }, async () => {
  assert.doesNotMatch((await home({ memberships: org("production") }, { is_inhouse_tech: ok(false) })).h, /data-testid="staff-home"/);
  assert.doesNotMatch((await home({ memberships: org("production") }, { is_inhouse_tech: bad })).h, /data-testid="staff-home"/);
  assert.doesNotMatch((await home({ memberships: org("production"), membershipsError: true })).h, /data-testid="staff-home"/);
});

let guard = null; try { guard = await import("../../src/lib/office-guard.ts"); } catch (e) { if (process.env.CI) throw e; }
test("Office pages: in-house technicians are sent away server-side; a failed check fails closed; office staff are not checked", { skip: skip || (!guard && "not loaded") }, async () => {
  const run = async (s) => { try { await guard.denyInhouseTech(s); return null; } catch (e) { return decodeURIComponent(String(e.message).replace(/\+/g, " ")); } };
  const sb = (r) => fakeSupabase({ rpc: { is_inhouse_tech: r } });
  const m = org("production");
  assert.match(await run({ isFreelancer: true, memberships: m, supabase: sb(ok(true)) }), /for the office team/);
  assert.match(await run({ isFreelancer: true, memberships: m, supabase: sb(bad) }), /Couldn't confirm/);
  assert.equal(await run({ isFreelancer: true, memberships: m, supabase: sb(ok(false)) }), null);
  const office = sb(ok(true)); assert.equal(await run({ isFreelancer: false, memberships: m, supabase: office }), null); assert.equal(office.calls.length, 0, "no check for office staff");
});
