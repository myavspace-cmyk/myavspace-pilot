// Gear drafting regressions (isolated stack only). Two defects found 2026-12-15 (review package, migration 4):
//  A. credit/discount lines (negative price) on quotes and approved changes were drafted as gear sections;
//  B. approved quotes must not change after gear is drafted (B1 guard). Today the app already refuses (save_quote): that
//     part runs now. The database-level checks need the reviewed fix: GEAR_FIX=1 once migration 4 is in the stack.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { as, must, skip as stackSkip, world, adminClient, RUN, withTz } from "./lib.mjs";

const fixSkip = stackSkip || (process.env.GEAR_FIX !== "1" ? "gear-drafting fix (migration 4) not in this stack (GEAR_FIX=1)" : false);
let W, A, P, PR;
before(async () => { if (stackSkip) return; W = await world(); A = await adminClient();
  [P, PR] = await Promise.all(["planner", "productionAdmin"].map((k) => as(W.email[k]))); });

async function show(tag) {
  const id = crypto.randomUUID(), d = "2027-04-20";
  must(await A.from("events").insert(await withTz(A, { id, name: `E2E gear ${tag} ${RUN}`, venue: "Hall", city: "X", start_date: d, end_date: d,
    planner_org: W.org.planner, production_org: W.org.production })), "event");
  return id;
}
const sections = async (ev) => must(await A.from("gear_sections").select("source, line_no, label, quote_qty").eq("event_id", ev).order("source").order("line_no"), "sections");
async function approvedQuote(ev, lines) {
  const q = must(await PR.rpc("save_quote", { p_event: ev, p_quote: null, p_title: "E2E", p_lines: lines, p_tax: 0, p_valid: "2027-04-20", p_notes: "", p_send: true }), "quote");
  must(await P.rpc("approve_quote", { p_quote: q }), "approve");
  return q;
}
const QUOTE = [{ label: "Projector package", qty: 2, rate: 900 }, { label: "Early-booking discount", qty: 1, rate: -200 }, { label: "LED wall", qty: 1, rate: 4000 }];

test("B (runs now): an approved quote can't be edited through the app", { skip: stackSkip }, async () => {
  const ev = await show("immutable"); const q = await approvedQuote(ev, QUOTE);
  const r = await PR.rpc("save_quote", { p_event: ev, p_quote: q, p_title: "E2E", p_lines: [{ label: "Projector package", qty: 3, rate: 900 }], p_tax: 0, p_valid: "2027-04-20", p_notes: "", p_send: true });
  assert.match(r.error?.message ?? "", /cannot be edited/);
  assert.equal((await sections(ev)).filter((s) => s.label === "Projector package")[0]?.quote_qty, 2);
});
test("A (records today's defect; flips with the fix): quote discount lines", { skip: stackSkip }, async () => {
  const ev = await show("discount"); await approvedQuote(ev, QUOTE);
  const labels = (await sections(ev)).map((s) => s.label);
  if (process.env.GEAR_FIX === "1") assert.deepEqual(labels, ["Projector package", "LED wall"]);
  else assert.ok(labels.includes("Early-booking discount"), "defect A present until migration 4 (remove this branch after)");
});
test("A: a quote discount line gets no section, and later lines keep their line numbers", { skip: fixSkip }, async () => {
  const ev = await show("lineno"); await approvedQuote(ev, QUOTE);
  assert.deepEqual((await sections(ev)).map((s) => [s.line_no, s.label]), [[1, "Projector package"], [3, "LED wall"]]);
});
test("A: credit and removal lines in an approved change get no sections; normal lines do", { skip: fixSkip }, async () => {
  const ev = await show("credit"); await approvedQuote(ev, QUOTE.slice(0, 1));
  must(await P.rpc("request_change", { p_event: ev, p_title: "E2E room swap", p_details: "E2E" }), "request");
  const c = must(await P.from("change_requests").select("id").eq("event_id", ev).single(), "change").id;
  must(await PR.rpc("propose_change", { p_change: c, p_lines: [{ label: "Remove second projector", qty: 1, rate: -500 }, { label: "Lectern mic", qty: 1, rate: 40 }, { label: "Credit", qty: 1, rate: -50 }],
    p_tax: 0, p_crew_need: "", p_impact: "", p_note: "" }), "propose");
  must(await P.rpc("respond_change", { p_change: c, p_rev: 1, p_action: "approve", p_note: "" }), "approve");
  assert.deepEqual((await sections(ev)).filter((s) => s.source === "change").map((s) => [s.line_no, s.label]), [[2, "Lectern mic"]]);
});
test("B1: the database refuses changes to an approved quote, even for the service role", { skip: fixSkip }, async () => {
  const ev = await show("guard"); const q = await approvedQuote(ev, QUOTE);
  const r = await A.from("quotes").update({ lines: [{ label: "Projector package", qty: 3, rate: 900 }] }).eq("id", q);
  assert.match(r.error?.message ?? "", /approved quote can't be changed/);
  const s = await A.from("quotes").update({ status: "sent" }).eq("id", q);
  assert.ok(s.error, "can't be un-approved either");
});
