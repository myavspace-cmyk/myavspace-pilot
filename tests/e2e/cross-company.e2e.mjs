// V5 after D2/D3. A missing privacy migration must fail the suite.
// One show owned by `production` with planner `planner`, crew from `labor`, a rental from `vendor`; every other company
// and person must see none of its private records. Fictional data only; loopback stack only.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { as, must, skip, world, adminClient, RUN, withTz } from "./lib.mjs";

function denied(result, expected) {
  assert.equal(result.error?.code, "P0001", "expected a database policy refusal");
  assert.match(result.error.message, expected);
}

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
  must(await A.from("worked_hours").insert({ offer_id: ids.offer, event_id: ev, time_in: "08:00", time_out: "16:00", hours: 8, status: "approved" }), "hours");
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

// Every role omitted from an allowlist must see zero rows.
const MATRIX = [
  ["events", ["planner", "productionAdmin", "warehouse", "inhouseTech", "laborProvider", "freelancer"]],
  ["offers", ["productionAdmin", "warehouse", "inhouseTech", "laborProvider", "freelancer"]],
  ["offer_pay", ["laborProvider", "freelancer"]],               // technician pay: never production, planner or other companies
  ["worked_hours", ["productionAdmin", "warehouse", "inhouseTech", "laborProvider", "freelancer"]],
  ["labor_invoices", ["productionAdmin", "laborProvider"]],     // production: admins and labor department only
  ["invoices", ["planner", "productionAdmin", "warehouse"]],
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
      const [key, id] = t === "rental_offers" ? ["request_id", ids.rreq]
        : t === "offer_pay" || t === "worked_hours" ? ["offer_id", ids.offer] : ["event_id", ids.event];
      const r = await c.from(t).update(row).eq(key, id).select();
      if (r.error) assert.equal(r.error.code, "42501", role + " " + t + " unexpected write error");
      else assert.deepEqual(r.data, [], role + " updated " + t);
    }
  }
  const pay = must(await A.from("offer_pay").select("pay_rate").eq("offer_id", ids.offer).single(), "pay");
  assert.equal(Number(pay.pay_rate), 45);
});
test("another production company cannot invoice or change a call", { skip }, async () => {
  const OUT = C.otherProduction;
  denied(await OUT.rpc("save_invoice", { p_event: ids.event, p_invoice: null, p_kind: "final", p_lines: [{ label: "x", qty: 1, rate: 1 }], p_tax: 0, p_due: null, p_notes: "", p_send: false }), /^Only the production company's office staff can .*$/);
  denied(await OUT.rpc("create_labor_invoice", { p_event: ids.event, p_labor: W.org.production2, p_lines: [{ offer_id: ids.offer, rate: 1 }], p_extra: [], p_notes: "", p_due: null }), /^Only a labor company admin can send invoices$/);
  denied(await OUT.rpc("change_call", { p_offer: ids.offer, p_call: "06:00", p_hours: 8, p_location: "", p_reason: "x" }), /^Only the labor company can change a call$/);
});
test("D2: in-house techs cannot read client invoices", { skip }, async () => {
  assert.equal(await sees("inhouseTech", "invoices"), false);
});
