// Full event lifecycle across companies, driven through the same database functions the app calls, each step as the
// person who does it in real life. After each step, the next party can see what they need and nobody else can.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { as, must, skip, world } from "./lib.mjs";

let W, P, PR, LA, F, F2, OUT;
before(async () => { if (skip) return; W = await world();
  [P, PR, LA, F, F2, OUT] = await Promise.all(["planner", "productionAdmin", "laborProvider", "freelancer", "freelancer2", "otherProduction"].map((k) => as(W.email[k]))); });
const L = (...a) => a.map(([label, qty, rate]) => ({ label, qty, rate }));

test("Planner → production → labor → technician → hours → invoices", { skip }, async () => {
  const ev = W.event.upcoming, date = W.dates.upcoming;
  // Quote: production sends, planner approves.
  const q = must(await PR.rpc("save_quote", { p_event: ev, p_quote: null, p_title: "E2E AV package", p_lines: L(["Audio", 1, 5000]), p_tax: 0, p_valid: date, p_notes: "E2E", p_send: true }), "quote");
  assert.equal((await OUT.from("quotes").select("id").eq("id", q)).data?.length ?? 0, 0, "rival can't see the quote");
  must(await P.rpc("approve_quote", { p_quote: q }), "approve");
  // Staffing: production creates and routes a position; labor offers it; the technician accepts.
  must(await PR.rpc("create_staffing_request", { p_event: ev, p_position: "A1 Audio Engineer", p_date: date, p_call: "07:00", p_hours: 10, p_headcount: 1 }), "position");
  const req = must(await PR.from("staffing_requests").select("id").eq("event_id", ev).eq("position", "A1 Audio Engineer").single(), "req").id;
  must(await PR.rpc("route_staffing", { p_request: req, p_labor_org: W.org.labor }), "route");
  assert.ok((await LA.from("staffing_requests").select("id").eq("id", req)).data?.length, "labor sees the routed request");
  const offer = must(await LA.rpc("send_offer", { p_request: req, p_freelancer: F.uid, p_pay: 55 }), "offer");
  assert.equal((await F2.from("offers").select("id").eq("id", offer)).data?.length ?? 0, 0, "another freelancer can't see this offer");
  must(await F.rpc("respond_offer", { p_offer: offer, p_accept: true }), "accept");
  // Call change, acknowledged by the technician.
  must(await LA.rpc("change_call", { p_offer: offer, p_call: "06:30", p_hours: 10.5, p_location: "Hall A", p_reason: "Doors earlier" }), "call change");
  assert.ok((await F.from("call_changes").select("id").eq("offer_id", offer)).data?.length, "technician sees the call change");
  must(await F.rpc("respond_call_change", { p_offer: offer, p_can_make: true }), "acknowledge");
});

test("After the show: hours submitted, reviewed and invoiced; labor pay never visible to the planner", { skip }, async () => {
  const ev = W.event.past, date = W.dates.past;
  const q = must(await PR.rpc("save_quote", { p_event: ev, p_quote: null, p_title: "E2E past", p_lines: L(["Audio", 1, 1000]), p_tax: 0, p_valid: date, p_notes: "E2E", p_send: true }), "quote");
  must(await P.rpc("approve_quote", { p_quote: q }), "approve");
  must(await PR.rpc("create_staffing_request", { p_event: ev, p_position: "V1 Video Engineer", p_date: date, p_call: "16:00", p_hours: 6, p_headcount: 1 }), "position");
  const req = must(await PR.from("staffing_requests").select("id").eq("event_id", ev).eq("position", "V1 Video Engineer").single(), "req").id;
  must(await PR.rpc("route_staffing", { p_request: req, p_labor_org: W.org.labor }), "route");
  const offer = must(await LA.rpc("send_offer", { p_request: req, p_freelancer: F.uid, p_pay: 50 }), "offer");
  must(await F.rpc("respond_offer", { p_offer: offer, p_accept: true }), "accept");
  must(await F.rpc("submit_hours", { p_offer: offer, p_in: "16:00", p_out: "22:30", p_break: 30, p_note: "E2E" }), "hours");
  must(await LA.rpc("review_hours", { p_offer: offer, p_approve: true, p_note: "" }), "approve hours");
  assert.equal((await P.from("offer_pay").select("offer_id").eq("offer_id", offer)).data?.length ?? 0, 0, "planner never sees crew pay");
  assert.equal((await OUT.from("offer_pay").select("offer_id").eq("offer_id", offer)).data?.length ?? 0, 0, "rival never sees crew pay");
  must(await PR.rpc("save_invoice", { p_event: ev, p_invoice: null, p_kind: "final", p_lines: L(["AV", 1, 1000]), p_tax: 0, p_due: date, p_notes: "E2E", p_send: true }), "planner invoice");
});
