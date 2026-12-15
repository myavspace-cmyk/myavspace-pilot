// Cross-company permissions on financial and operational records (isolated stack only). Runs against TODAY's schema:
// it pins current behaviour before any of the six proposed migrations, so a migration that widens access fails here.
// One show owned by `production` with planner `planner`, crew from `labor`, a rental from `vendor`; every other company
// and person must see none of its private records. Fictional data only; loopback stack only.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { as, must, skip, world, adminClient, RUN, withTz } from "./lib.mjs";

let W, A, C = {}, ids = {};
const ROLES = ["planner", "productionAdmin", "warehouse", "laborProvider", "freelancer", "freelancer2", "otherProduction", "vendorAdmin", "dualRole", "inhouseTech"];
before(async () => { if (skip) return; W = await world(); A = await adminClient();
  for (const k of ROLES) C[k] = await as(W.email[k]);
  const ev = ids.event = crypto.randomUUID(), d = "2027-05-12";
  must(await A.from("events").insert(await withTz(A, { id: ev, name: `E2E XCo ${RUN}`, venue: "Hall", city: "X", start_date: d, end_date: d, planner_org: W.org.planner, production_org: W.org.production })), "event");
  ids.req = crypto.randomUUID();
  must(await A.from("staffing_requests").insert({ id: ids.req, event_id: ev, position: "A1", work_date: d, call_time: "08:00", hours: 8, headcount: 1, labor_org: W.org.labor, status: "filled" }), "position");
  ids.offer = crypto.randomUUID();
  must(await A.from("offers").insert({ id: ids.offer, request_id: ids.req, event_id: ev, freelancer_id: C.freelancer.uid, status: "confirmed", sent_by: C.laborProvider.uid }), "offer");
  must(await A.from("offer_pay").insert({ offer_id: ids.offer, pay_rate: 45, pay_unit: "hour" }), "pay");
  must(await A.from("worked_hours").insert({ offer_id: ids.offer, event_id: ev, hours: 8, status: "approved" }), "hours");
  must(await A.from("labor_invoices").insert({ event_id: ev, labor_org: W.org.labor, production_org: W.org.production, lines: [{ offer_id: ids.offer, qty: 8, rate: 65, amount: 520 }], total: 520 }), "labor invoice");
  must(await A.from("invoices").insert({ event_id: ev, kind: "deposit", lines: [{ label: "Deposit", qty: 1, rate: 1000 }], subtotal: 1000, total: 1000, status: "sent" }), "client invoice");
  ids.rreq = crypto.randomUUID();
  must(await A.from("rental_requests").insert({ id: ids.rreq, event_id: ev, renter_org: W.org.production, title: "E2E rental", start_date: d, end_date: d }), "rental request");
  must(await A.from("rental_offers").insert({ request_id: ids.rreq, vendor_org: W.org.vendor, status: "quoted", quote_total: 750 }), "rental offer");
  must(await A.from("gear_sections").insert({ event_id: ev, source: "manual", label: "E2E section" }), "gear section");
});

const Q = {
  offer_pay: (c) => c.from("offer_pay").select("offer_id").eq("offer_id", ids.offer),
  worked_hours: (c) => c.from("worked_hours").select("offer_id").eq("offer_id", ids.offer),
  offers: (c) => c.from("offers").select("id").eq("id", ids.offer),
  labor_invoices: (c) => c.from("labor_invoices").select("id").eq("event_id", ids.event),
  invoices: (c) => c.from("invoices").select("id").eq("event_id", ids.event),
  rental_offers: (c) => c.from("rental_offers").select("id").eq("request_id", ids.rreq),
  gear_sections: (c) => c.from("gear_sections").select("id").eq("event_id", ids.event),
  events: (c) => c.from("events").select("id").eq("id", ids.event),
};
async function sees(role, table) { const r = await Q[table](C[role]); assert.equal(r.error, null, `${role} ${table}: ${r.error?.message}`); return (r.data ?? []).length > 0; }

// [record, roles that see it TODAY]. Every other role in ROLES must not. Derived from the current policies (2026-12-15):
// offers / worked_hours: the person, the sending labor company, and every production member (manages_offer).
// KNOWN GAP (pre-existing, not fixed here: changing access needs approval): in-house techs are production members, so
// they can read client invoices (invoices_select) and open the money page. Pinned below so any change is deliberate; the
// desired rule is the skipped test at the end.
const MATRIX = [
  ["events", ["planner", "productionAdmin", "warehouse", "inhouseTech", "laborProvider", "freelancer"]],
  ["offers", ["productionAdmin", "warehouse", "inhouseTech", "laborProvider", "freelancer"]],
  ["offer_pay", ["laborProvider", "freelancer"]],               // technician pay: never production, planner or other companies
  ["worked_hours", ["productionAdmin", "warehouse", "inhouseTech", "laborProvider", "freelancer"]],
  ["labor_invoices", ["productionAdmin", "laborProvider"]],     // production: admins and labor department only
  ["invoices", process.env.FIN_FIX === "1" ? ["planner", "productionAdmin", "warehouse"] : ["planner", "productionAdmin", "warehouse", "inhouseTech"]],   // KNOWN GAP until the fix
  ["rental_offers", ["productionAdmin", "warehouse", "vendorAdmin"]],
  ["gear_sections", ["productionAdmin", "warehouse"]],
];
for (const [table, allowed] of MATRIX) {
  test(`${table}: visible to ${allowed.join(", ")} only`, { skip }, async () => {
    const wrong = [];
    for (const role of ROLES) { const v = await sees(role, table); if (v !== allowed.includes(role)) wrong.push(`${role} ${v ? "sees" : "doesn't see"}`); }
    assert.deepEqual(wrong, [], `unexpected visibility for ${table}`);
  });
}
test("writes: no company can write another company's financial rows directly (no table write grants)", { skip }, async () => {
  for (const role of ["otherProduction", "planner", "laborProvider", "vendorAdmin", "freelancer"]) {
    const c = C[role];
    for (const [t, row] of [["offer_pay", { pay_rate: 1 }], ["labor_invoices", { total: 1 }], ["invoices", { total: 1 }], ["worked_hours", { hours: 99 }], ["rental_offers", { quote_total: 1 }]]) {
      const r = await c.from(t).update(row).eq(t === "offer_pay" || t === "worked_hours" ? "offer_id" : "event_id", t === "offer_pay" || t === "worked_hours" ? ids.offer : ids.event).select();
      assert.ok(r.error || (r.data ?? []).length === 0, `${role} updated ${t}`);
    }
  }
  const pay = must(await A.from("offer_pay").select("pay_rate").eq("offer_id", ids.offer).single(), "pay");
  assert.equal(Number(pay.pay_rate), 45);
});
test("cross-company RPC misuse: another production company can't send offers, approve hours or invoice on this show", { skip }, async () => {
  const OUT = C.otherProduction;
  assert.ok((await OUT.rpc("save_invoice", { p_event: ids.event, p_invoice: null, p_kind: "final", p_lines: [{ label: "x", qty: 1, rate: 1 }], p_tax: 0, p_due: null, p_notes: "", p_send: false })).error);
  assert.ok((await OUT.rpc("create_labor_invoice", { p_event: ids.event, p_labor: W.org.production2, p_lines: [{ offer_id: ids.offer, rate: 1 }], p_extra: [], p_notes: "", p_due: null })).error);
  assert.ok((await OUT.rpc("change_call", { p_offer: ids.offer, p_call: "06:00", p_hours: 8, p_location: "", p_reason: "x" })).error);
});
test("desired: in-house techs can't read client invoices (owner-approved fix; see financial-privacy.e2e.mjs)", { skip: skip || (process.env.FIN_FIX !== "1" ? "fix not in this stack (FIN_FIX=1)" : false) }, async () => {
  assert.equal(await sees("inhouseTech", "invoices"), false);
});
