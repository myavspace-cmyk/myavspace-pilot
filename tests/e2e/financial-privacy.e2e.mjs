// Financial privacy correction (owner decision 1, #12 7722109781): in-house technicians don't see or change client
// financial records unless an admin authorizes them, and then read-only. Database (RLS, RPCs) and app (direct URLs) checks.
// Needs the reviewed fix in the isolated stack and the fix branch's app: FIN_FIX=1. Until then the current behaviour is
// pinned by cross-company.e2e.mjs (KNOWN GAP). Fictional data only; loopback stack only.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { APP, as, must, skip as stackSkip, world, adminClient, runPassword, RUN, withTz } from "./lib.mjs";

const skip = stackSkip || (process.env.FIN_FIX !== "1" ? "financial privacy fix not in this stack (FIN_FIX=1)" : false);
let W, A, C = {}, ev, quote, inv, change, browser;
before(async () => { if (skip) return; W = await world(); A = await adminClient();
  for (const k of ["planner", "productionAdmin", "laborDept", "warehouse", "inhouseTech", "otherProduction", "dualRole"]) C[k] = await as(W.email[k]);
  ev = crypto.randomUUID();
  must(await A.from("events").insert(await withTz(A, { id: ev, name: `E2E FinPriv ${RUN}`, venue: "Hall", city: "X", start_date: "2027-06-01", end_date: "2027-06-01", planner_org: W.org.planner, production_org: W.org.production })), "event");
  quote = must(await C.productionAdmin.rpc("save_quote", { p_event: ev, p_quote: null, p_title: "E2E", p_lines: [{ label: "Audio", qty: 1, rate: 1000 }], p_tax: 0, p_valid: "2027-06-01", p_notes: "", p_send: true }), "quote");
  must(await C.planner.rpc("approve_quote", { p_quote: quote }), "approve");
  inv = must(await C.productionAdmin.rpc("save_invoice", { p_event: ev, p_invoice: null, p_kind: "deposit", p_lines: [{ label: "Deposit", qty: 1, rate: 300 }], p_tax: 0, p_due: null, p_notes: "", p_send: true }), "invoice");
  must(await C.planner.rpc("request_change", { p_event: ev, p_title: "E2E extra mic", p_details: "E2E" }), "change");
  change = must(await C.planner.from("change_requests").select("id").eq("event_id", ev).single(), "change id").id;
  must(await C.productionAdmin.rpc("propose_change", { p_change: change, p_lines: [{ label: "Mic", qty: 1, rate: 40 }], p_tax: 0, p_crew_need: "", p_impact: "", p_note: "" }), "propose");
});
after(async () => { await browser?.close(); });

const READS = {
  quotes: (c) => c.from("quotes").select("id").eq("event_id", ev),
  quote_revisions: (c) => c.from("quote_revisions").select("quote_id").eq("event_id", ev),
  invoices: (c) => c.from("invoices").select("id").eq("event_id", ev),
  change_revisions: (c) => c.from("change_revisions").select("change_id").eq("event_id", ev),
};
const rows = async (c, t) => { const r = await READS[t](c); assert.equal(r.error, null, r.error?.message); return (r.data ?? []).length; };

test("RLS: in-house tech reads no client financials; production staff, labor coordinators, warehouse and the planner keep theirs", { skip }, async () => {
  for (const t of Object.keys(READS)) {
    assert.equal(await rows(C.inhouseTech, t), 0, `inhouseTech ${t}`);
    for (const k of ["productionAdmin", "laborDept", "warehouse", "planner"]) assert.ok(await rows(C[k], t) > 0, `${k} ${t}`);
    assert.equal(await rows(C.otherProduction, t), 0, `otherProduction ${t}`);
  }
  assert.equal((await C.inhouseTech.from("change_requests").select("id").eq("event_id", ev)).data?.length, 1, "change titles stay visible (no prices)");
});
test("RPCs: in-house tech can't read totals or write quotes, invoices, payments or change prices", { skip }, async () => {
  const T = C.inhouseTech;
  assert.ok((await T.rpc("event_money", { p_event: ev })).error);
  assert.ok((await T.rpc("save_quote", { p_event: ev, p_quote: null, p_title: "x", p_lines: [{ label: "x", qty: 1, rate: 1 }], p_tax: 0, p_valid: null, p_notes: "", p_send: false })).error);
  assert.ok((await T.rpc("save_invoice", { p_event: ev, p_invoice: null, p_kind: "progress", p_lines: [{ label: "x", qty: 1, rate: 1 }], p_tax: 0, p_due: null, p_notes: "", p_send: true })).error);
  assert.ok((await T.rpc("set_invoice_status", { p_invoice: inv, p_status: "paid", p_note: "" })).error);
  assert.ok((await T.rpc("propose_change", { p_change: change, p_lines: [{ label: "x", qty: 1, rate: 1 }], p_tax: 0, p_crew_need: "", p_impact: "", p_note: "" })).error);
  assert.ok((await T.rpc("add_change_position", { p_change: change, p_position: "A2", p_date: "2027-06-01", p_call: "08:00", p_hours: 8, p_headcount: 1 })).error);
  assert.equal(must(await A.from("invoices").select("status").eq("id", inv).single(), "inv").status, "sent", "nothing changed");
  must(await C.productionAdmin.rpc("event_money", { p_event: ev }), "production admin still reads totals");
});
test("authorization: an admin can grant read-only access with a reason; the tech still can't write; revoking removes it", { skip }, async () => {
  const T = C.inhouseTech;
  assert.ok((await T.rpc("set_finance_access", { p_org: W.org.production, p_user: T.uid, p_on: true, p_reason: "self" })).error, "can't grant themselves");
  assert.ok((await C.productionAdmin.rpc("set_finance_access", { p_org: W.org.production, p_user: T.uid, p_on: true, p_reason: "" })).error, "reason required");
  must(await C.productionAdmin.rpc("set_finance_access", { p_org: W.org.production, p_user: T.uid, p_on: true, p_reason: "E2E bids" }), "grant");
  assert.ok(await rows(T, "quotes") > 0);
  assert.ok((await T.rpc("save_invoice", { p_event: ev, p_invoice: null, p_kind: "progress", p_lines: [{ label: "x", qty: 1, rate: 1 }], p_tax: 0, p_due: null, p_notes: "", p_send: false })).error, "still no writes");
  must(await C.productionAdmin.rpc("set_finance_access", { p_org: W.org.production, p_user: T.uid, p_on: false, p_reason: "E2E done" }), "revoke");
  assert.equal(await rows(T, "quotes"), 0);
  assert.equal(must(await C.productionAdmin.from("finance_access_log").select("granted").eq("user_id", T.uid), "log").length, 2);
});
test("dual-role account (member of another production company + freelancer): no access to this show's client financials", { skip }, async () => {
  for (const t of Object.keys(READS)) assert.equal(await rows(C.dualRole, t), 0, t);
});
test("direct URLs: the tech gets a 404 on the money page and no prices on the show, billing or quote-request pages", { skip }, async () => {
  const { chromium } = await import("playwright"); browser = await chromium.launch();
  const p = await (await browser.newContext()).newPage();
  await p.goto(`${APP}/login`);
  await p.getByTestId("login-email").fill(W.email.inhouseTech); await p.getByTestId("login-password").fill(runPassword());
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 }), p.getByTestId("login-submit").click()]);
  const money = await p.goto(`${APP}/events/${ev}/money`); assert.equal(money?.status(), 404);
  await p.goto(`${APP}/events/${ev}`);
  assert.equal(await p.getByTestId("quote").count(), 0); assert.equal(await p.getByTestId("revised-total").count(), 0);
  assert.doesNotMatch(await p.content(), /\$1,000|\$300\.00|\$40\.00/);
  await p.goto(`${APP}/requests`); assert.equal(await p.getByTestId("requests-restricted").count(), 1);
  await p.goto(`${APP}/billing`); assert.doesNotMatch(await p.content(), new RegExp(`E2E FinPriv ${RUN}`));
});
