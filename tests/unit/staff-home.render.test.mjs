// Internal staff (in-house technicians on their company's own staff roster): renders the REAL home page and checks the
// staff dashboard (own bookings, hours, profile; no crew invoices or gig applications) and its routing.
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
const bad = { data: null, error: { message: "permission denied" } };
const T = "2026-12-12";
const offer = { id: "o1", status: "confirmed", event_id: "e1", call_time: null, hours: null, location: null, change_pending: false,
  staffing_requests: { position: "A1 — Audio Engineer", work_date: "2026-12-16", call_time: "07:00:00", hours: 10 }, events: { name: "Harbor Tech Expo", venue: "Pier 9", city: "Seattle" }, worked_hours: null };
const org = (kind) => [{ org_id: "c1", role: "member", orgs: { id: "c1", name: kind === "labor" ? "Lakeside Labor" : "Northwind Productions", kind } }];
async function home(who, rpc = {}) {
  const calls = [];
  const sb = fakeSupabase({ tables: { events: ok([]), notifications: { data: null, count: 0, error: null }, offers: ok([offer]), call_changes: ok([]), crew_invoices: ok([{ id: "x", number: "CI-1", total: 99, status: "sent", created_at: "2026-12-01T00:00:00Z", paid_at: null }]),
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
