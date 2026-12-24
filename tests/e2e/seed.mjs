// Creates a fresh fictional world on the THROWAWAY stack: one account per supported role, the companies they belong to,
// and shows at different dates. Accounts are created the way the product creates them (a pilot invite, then sign-up;
// the auth trigger adds the profile, membership and roster link). Nothing here can reach the pilot (lib.mjs).
import { adminClient, must, runPassword, RUN, uid, withTz } from "./lib.mjs";

const D = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const ORG = { planner: uid(), rivalPlanner: uid(), production: uid(), production2: uid(), labor: uid(), vendor: uid() };
const mail = (k) => `e2e.${k}.${RUN}@example.test`;
// Every supported role. dept/staff describe how the person sits inside their company.
export const ROLES = {
  planner:        { org: "planner",     role: "admin" },
  productionAdmin:{ org: "production",  role: "admin" },
  productionOffice:{ org: "production", role: "member" },
  laborDept:      { org: "production",  role: "member", dept: "labor" },
  warehouse:      { org: "production",  role: "member", dept: "warehouse" },
  inhouseTech:    { org: "production",  role: "member", staff: true },
  coworker:       { org: "production",  role: "member", staff: true },
  otherProduction:{ org: "production2", role: "admin" },
  laborProvider:  { org: "labor",       role: "admin" },
  laborCoordinator: { org: "labor",     role: "member", dept: "labor" },
  laborOffice:    { org: "labor",       role: "member", dept: null },
  vendorAdmin:    { org: "vendor",      role: "admin" },
  freelancer:     { freelancerOf: "labor" },
  freelancer2:    { freelancerOf: "labor" },
  dualRole:       { org: "production2", role: "member", freelancerOf: "labor" },
};
export const EMAIL = Object.fromEntries(Object.keys(ROLES).map((k) => [k, mail(k)]));
export const EVENT = { upcoming: uid(), past: uid(), other: uid() };

export async function seed() {
  const admin = await adminClient();
  must(await admin.from("orgs").insert([
    { id: ORG.planner, name: `E2E Planning ${RUN}`, kind: "planner", rents_gear: false },
    { id: ORG.rivalPlanner, name: `E2E Rival Planning ${RUN}`, kind: "planner", rents_gear: false },
    { id: ORG.production, name: `E2E Productions ${RUN}`, kind: "production", rents_gear: false },
    { id: ORG.production2, name: `E2E Rival Productions ${RUN}`, kind: "production", rents_gear: false },
    { id: ORG.labor, name: `E2E Labor ${RUN}`, kind: "labor", rents_gear: false },
    { id: ORG.vendor, name: `E2E Rentals ${RUN}`, kind: "production", rents_gear: true },
  ]), "orgs");
  must(await admin.from("pilot_invites").insert(Object.entries(ROLES).map(([k, r]) => ({
    email: EMAIL[k], full_name: `E2E ${k}`, role: r.role ?? "member", org_id: r.org ? ORG[r.org] : null,
    freelancer_of: r.freelancerOf ? ORG[r.freelancerOf] : null }))), "invites");
  const ids = {};
  for (const k of Object.keys(ROLES)) {
    const { data, error } = await admin.auth.admin.createUser({ email: EMAIL[k], password: runPassword(), email_confirm: true });
    if (error) throw new Error(`create ${k}: ${error.message}`);
    ids[k] = data.user.id;
  }
  for (const [k, r] of Object.entries(ROLES)) {
    if ("dept" in r) must(await admin.from("memberships").update({ department: r.dept }).eq("org_id", ORG[r.org]).eq("user_id", ids[k]), `dept ${k}`);
    if (r.staff) must(await admin.from("labor_roster").insert({ labor_org: ORG[r.org], user_id: ids[k], staff: true, rate_unit: "hour" }), `staff ${k}`);
  }
  must(await admin.from("events").insert(await withTz(admin, [
    { id: EVENT.upcoming, name: `E2E Summit ${RUN}`, venue: "Hall A", city: "Chicago", start_date: D(5), end_date: D(6), planner_org: ORG.planner, production_org: ORG.production },
    { id: EVENT.past, name: `E2E Mixer ${RUN}`, venue: "Hall B", city: "Chicago", start_date: D(-5), end_date: D(-5), planner_org: ORG.planner, production_org: ORG.production },
    { id: EVENT.other, name: `E2E Rival Show ${RUN}`, venue: "Hall C", city: "Denver", _tz: "America/Denver", start_date: D(7), end_date: D(7), planner_org: ORG.rivalPlanner, production_org: ORG.production2 },
  ])), "events");
  return { ids, D };
}
