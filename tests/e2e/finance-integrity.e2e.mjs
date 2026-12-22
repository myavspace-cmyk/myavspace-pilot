// Financial integrity (migration 3, finance-integrity.draft.sql): no duplicate charges, with legitimate deposits,
// installments, credits and corrected invoices still possible. Needs the reviewed migration in the isolated stack:
// FIN_INTEGRITY=1. The same rules were run in a throwaway local Postgres (results in db-migration-review.md).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { as, must, skip as stackSkip, world, adminClient, RUN } from "./lib.mjs";

const skip = stackSkip || (process.env.FIN_INTEGRITY !== "1" ? "financial-integrity migration not in this stack (FIN_INTEGRITY=1)" : false);
let W, A, P, PR, LA, ev;
before(async () => { if (skip) return; W = await world(); A = await adminClient();
  [P, PR, LA] = await Promise.all(["planner", "productionAdmin", "laborProvider"].map((k) => as(W.email[k])));
  ev = crypto.randomUUID();
  must(await A.from("events").insert({ id: ev, name: `E2E Money ${RUN}`, venue: "Hall", city: "Chicago", start_date: "2027-07-01", end_date: "2027-07-01",
    planner_org: W.org.planner, production_org: W.org.production, time_zone: "America/Chicago" }), "event");
  const q = must(await PR.rpc("save_quote", { p_event: ev, p_quote: null, p_title: "E2E", p_lines: [{ label: "Show", qty: 1, rate: 1000 }], p_tax: 0, p_valid: "2027-07-01", p_notes: "", p_send: true }), "quote");
  must(await P.rpc("approve_quote", { p_quote: q }), "approve");
});
const send = (kind, amount, creditFor = null) => PR.rpc("save_invoice", { p_event: ev, p_invoice: null, p_kind: kind, p_lines: [{ label: `E2E ${kind}`, qty: 1, rate: amount }],
  p_tax: 0, p_due: null, p_notes: "", p_send: true, p_credit_for: creditFor });
const billed = async () => must(await A.from("invoices").select("subtotal").eq("event_id", ev).in("status", ["sent", "paid"]), "billed").reduce((a, r) => a + Number(r.subtotal), 0);

test("deposit + installments + final up to the approved total; nothing beyond it; one live final", { skip }, async () => {
  must(await send("deposit", 300), "deposit"); must(await send("progress", 250), "installment 1"); const i2 = must(await send("progress", 250), "installment 2");
  assert.match((await send("final", 250)).error?.message ?? "", /more than the client approved/);
  const fin = must(await send("final", 200), "final");
  assert.equal(await billed(), 1000);
  assert.ok((await send("progress", 1)).error, "nothing more");
  globalThis.__inv = { i2, fin };
});
test("an approved change order raises the cap by its latest revision only", { skip }, async () => {
  must(await P.rpc("request_change", { p_event: ev, p_title: "E2E extra", p_details: "E2E" }), "request");
  const c = must(await P.from("change_requests").select("id").eq("event_id", ev).single(), "c").id;
  for (const t of [300, 150]) must(await PR.rpc("propose_change", { p_change: c, p_lines: [{ label: "Extra", qty: 1, rate: t }], p_tax: 0, p_crew_need: "", p_impact: "", p_note: "" }), "propose");
  must(await P.rpc("respond_change", { p_change: c, p_rev: 2, p_action: "approve", p_note: "" }), "approve");
  must(await send("progress", 150), "invoice the change");
  assert.ok((await send("progress", 0.01)).error, "latest revision (150), not 300 + 150");
});
test("credits: negative, against one sent/paid invoice of this show, never more than it; they free room to re-invoice", { skip }, async () => {
  const { i2 } = globalThis.__inv;
  must(await send("credit", -100, i2), "credit 100");
  assert.match((await send("credit", -200, i2)).error?.message ?? "", /credit more than/);
  assert.ok((await send("credit", 10, i2)).error, "positive credit");
  assert.ok((await send("credit", -10, null)).error, "no original");
  must(await send("progress", 100), "re-invoice the corrected amount");
});
test("corrections: a sent invoice is voided and reissued; a paid one can't be voided and is corrected by a credit note", { skip }, async () => {
  must(await send("credit", -10, globalThis.__inv.i2), "free 10 of room");
  const sent = must(await send("progress", 1), "small");
  must(await PR.rpc("set_invoice_status", { p_invoice: sent, p_status: "void", p_note: "wrong amount" }), "void");
  must(await send("progress", 1), "reissue");
  const { fin } = globalThis.__inv;
  must(await PR.rpc("set_invoice_status", { p_invoice: fin, p_status: "paid", p_note: "E2E" }), "paid");
  assert.ok((await PR.rpc("set_invoice_status", { p_invoice: fin, p_status: "void", p_note: "" })).error, "paid can't be voided");
  must(await send("credit", -50, fin), "credit note on a paid invoice");
  const hist = must(await A.from("financial_adjustments").select("kind").eq("event_id", ev), "history").map((h) => h.kind);
  assert.ok(hist.includes("void") && hist.includes("status_change"));
});
test("labor invoices: two simultaneous sends can't bill the same shift twice; a void frees it", { skip }, async () => {
  const req = crypto.randomUUID(), off = crypto.randomUUID(), F = await as(W.email.freelancer);
  must(await A.from("staffing_requests").insert({ id: req, event_id: ev, position: "A1", work_date: "2027-07-01", call_time: "08:00", hours: 8, headcount: 1, labor_org: W.org.labor, status: "filled" }), "position");
  must(await A.from("offers").insert({ id: off, request_id: req, event_id: ev, freelancer_id: F.uid, status: "confirmed", sent_by: LA.uid }), "offer");
  must(await A.from("worked_hours").insert({ offer_id: off, event_id: ev, hours: 8, status: "approved" }), "hours");
  const LA2 = await as(W.email.laborProvider);
  const args = { p_event: ev, p_labor: W.org.labor, p_lines: [{ offer_id: off, rate: 65 }], p_extra: [], p_notes: "", p_due: null };
  const [a, b] = await Promise.all([LA.rpc("create_labor_invoice", args), LA2.rpc("create_labor_invoice", args)]);
  assert.equal([a, b].filter((r) => !r.error).length, 1, "exactly one invoice");
  const inv = (a.error ? b : a).data;
  must(await LA.rpc("set_labor_invoice", { p_invoice: inv, p_status: "void", p_note: "E2E" }), "void");
  must(await LA.rpc("create_labor_invoice", args), "re-bill after void");
});
test("history: a worked-hours correction and a pay-rate change are recorded, append-only", { skip }, async () => {
  const off = must(await A.from("worked_hours").select("offer_id").eq("event_id", ev).single(), "wh").offer_id;
  must(await A.from("worked_hours").update({ hours: 9 }).eq("offer_id", off), "correct");
  const h = must(await A.from("financial_adjustments").select("kind, before, after").eq("ref_id", off), "hist");
  assert.ok(h.some((x) => x.kind === "hours_correction" && Number(x.before.hours) === 8 && Number(x.after.hours) === 9));
  await LA.from("financial_adjustments").delete().eq("ref_id", off);    // no delete grant: refused or no rows affected
  assert.equal(must(await A.from("financial_adjustments").select("id").eq("ref_id", off), "still").length, h.length, "no user can delete history");
});
