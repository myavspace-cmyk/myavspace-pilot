// Financial privacy correction (owner decision 1, #12 7722109781): in-house technicians don't see or change client
// financial records unless an admin authorizes them, and then read-only. Database (RLS, RPCs) and app (direct URLs) checks.
// V5 D2 and D3 are mandatory on the isolated stack.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { APP, as, must, skip, world, adminClient, runPassword, RUN, withTz } from "./lib.mjs";

function denied(result, expected) {
  assert.equal(result.error?.code, "P0001", "expected a database policy refusal");
  assert.match(result.error.message, expected);
}

let W, A, C = {}, ev, quote, inv, change, browser;
before(async () => { if (skip) return; W = await world(); A = await adminClient();
  for (const k of ["planner", "productionAdmin", "laborDept", "warehouse", "inhouseTech", "otherProduction", "dualRole",
    "coworker", "laborProvider", "laborCoordinator", "laborOffice", "freelancer", "freelancer2"]) C[k] = await as(W.email[k]);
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
    for (const k of ["otherProduction", "laborProvider", "laborOffice", "freelancer"])
      assert.equal(await rows(C[k], t), 0, k + " " + t);
  }
  assert.equal((await C.inhouseTech.from("change_requests").select("id").eq("event_id", ev)).data?.length, 1, "change titles stay visible (no prices)");
});
test("RPCs: in-house tech can't read totals or write quotes, invoices, payments or change prices", { skip }, async () => {
  const T = C.inhouseTech;
  denied(await T.rpc("event_money", { p_event: ev }), /^Not found$/);
  denied(await T.rpc("save_quote", { p_event: ev, p_quote: null, p_title: "x", p_lines: [{ label: "x", qty: 1, rate: 1 }], p_tax: 0, p_valid: null, p_notes: "", p_send: false }), /^Only the production company's office staff can .*$/);
  denied(await T.rpc("save_invoice", { p_event: ev, p_invoice: null, p_kind: "progress", p_lines: [{ label: "x", qty: 1, rate: 1 }], p_tax: 0, p_due: null, p_notes: "", p_send: true }), /^Only the production company's office staff can .*$/);
  denied(await T.rpc("set_invoice_status", { p_invoice: inv, p_status: "paid", p_note: "" }), /^Only the production company's office staff can .*$/);
  denied(await T.rpc("propose_change", { p_change: change, p_lines: [{ label: "x", qty: 1, rate: 1 }], p_tax: 0, p_crew_need: "", p_impact: "", p_note: "" }), /^Only the production company's office staff can .*$/);
  denied(await T.rpc("add_change_position", { p_change: change, p_position: "A2", p_date: "2027-06-01", p_call: "08:00", p_hours: 8, p_headcount: 1 }), /^Only the production company's office staff can .*$/);
  assert.equal(must(await A.from("invoices").select("status").eq("id", inv).single(), "inv").status, "sent", "nothing changed");
  must(await C.productionAdmin.rpc("event_money", { p_event: ev }), "production admin still reads totals");
});
test("authorization: an admin can grant read-only access with a reason; the tech still can't write; revoking removes it", { skip }, async () => {
  const T = C.inhouseTech;
  denied(await T.rpc("set_finance_access", { p_org: W.org.production, p_user: T.uid, p_on: true, p_reason: "self" }), /^Only a company admin can change this$/);
  denied(await C.productionAdmin.rpc("set_finance_access", { p_org: W.org.production, p_user: T.uid, p_on: true, p_reason: "" }), /^Give a reason for this change$/);
  must(await C.productionAdmin.rpc("set_finance_access", { p_org: W.org.production, p_user: T.uid, p_on: true, p_reason: "E2E bids" }), "grant");
  try {
    for (const t of Object.keys(READS)) assert.ok(await rows(T, t) > 0, t);
    assert.equal(must(await T.rpc("sees_crew_pay", { p_org: W.org.production }), "finance only"), false);
    denied(await T.rpc("save_invoice", { p_event: ev, p_invoice: null, p_kind: "progress", p_lines: [{ label: "x", qty: 1, rate: 1 }], p_tax: 0, p_due: null, p_notes: "", p_send: false }), /^Only the production company's office staff can .*$/);
  } finally {
    must(await C.productionAdmin.rpc("set_finance_access", { p_org: W.org.production, p_user: T.uid, p_on: false, p_reason: "E2E done" }), "revoke");
  }
  for (const t of Object.keys(READS)) assert.equal(await rows(T, t), 0, t);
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
  assert.equal((await p.goto(`${APP}/events/${ev}`))?.status(), 200);
  assert.equal(await p.getByTestId("event-name").innerText(), "E2E FinPriv " + RUN);
  assert.equal(await p.getByTestId("quote").count(), 0); assert.equal(await p.getByTestId("revised-total").count(), 0);
  assert.doesNotMatch(await p.content(), /\$1,000|\$300\.00|\$40\.00/);
  // #75 checks office access before rendering either page. A login or error redirect is not a pass.
  for (const path of ["/requests", "/billing"]) {
    const response = await p.goto(APP + path);
    assert.equal(response?.status(), 200);
    const landing = new URL(p.url());
    assert.equal(landing.pathname, "/");
    assert.equal(landing.searchParams.get("err"), "That page is for the office team.");
    assert.doesNotMatch(await p.content(), /\$1,000|\$300\.00|\$40\.00/);
  }
});

// D3: keep the payroll recipient distinct from the person whose compensation is under test.
const companies = [
  { kind: "production", admin: "productionAdmin", coordinator: "laborDept", member: "inhouseTech",
    worker: "coworker", peer: "inhouseTech", rate: 42 },
  { kind: "labor", admin: "laborProvider", coordinator: "laborCoordinator", member: "laborOffice",
    worker: "freelancer", peer: "freelancer2", rate: 53 },
];

for (const { kind, admin, coordinator, member, worker, peer, rate } of companies) {
  test("D3 " + kind + ": own pay, coworker privacy, payroll grant/revoke and private notes", { skip }, async () => {
    const org = W.org[kind], recipient = C[member].uid, user = C[worker].uid;
    const note = "Private " + kind + " " + RUN;
    // Labor members default into the labor department on insert. Check the effective fixture.
    const membership = must(await A.from("memberships").select("role,department")
      .eq("org_id", org).eq("user_id", recipient).single(), "payroll candidate");
    assert.deepEqual(membership, { role: "member", department: null });
    must(await A.from("labor_roster").update({ default_rate: rate, rate_unit: "hour", notes: note })
      .eq("labor_org", org).eq("user_id", user).select("user_id").single(), "worker terms");
    const req = crypto.randomUUID(), offer = crypto.randomUUID();
    must(await A.from("staffing_requests").insert({ id: req, event_id: ev, position: "A1",
      work_date: "2027-06-01", call_time: "09:00", hours: 8, headcount: 1, labor_org: org, status: "filled" }), "request");
    must(await A.from("offers").insert({ id: offer, request_id: req, event_id: ev,
      freelancer_id: user, status: "confirmed", sent_by: C[admin].uid }), "booking");
    must(await A.from("offer_pay").insert({ offer_id: offer, pay_rate: rate, pay_unit: "hour" }), "booking pay");

    async function checkPay(role, allowed) {
      const pay = must(await C[role].from("offer_pay").select("pay_rate,pay_unit").eq("offer_id", offer), role);
      assert.deepEqual(pay, allowed ? [{ pay_rate: rate, pay_unit: "hour" }] : [], role + " offer pay");
    }
    async function checkRoster(role, pay, notes) {
      const roster = must(await C[role].rpc("labor_crew", { p_labor_org: org }), role);
      const row = roster.find((r) => r.user_id === user);
      assert.ok(row, role + " must see the worker");
      assert.equal(row.default_rate, pay ? rate : null, role + " default rate");
      assert.equal(row.rate_unit, pay ? "hour" : null, role + " rate unit");
      assert.equal(row.notes, notes ? note : null, role + " private notes");
      await checkPay(role, pay);
    }
    for (const role of [admin, coordinator]) await checkRoster(role, true, true);
    await checkPay(worker, true);
    await checkPay(peer, false);
    if (kind === "production") await checkRoster(worker, true, false);
    const own = must(await C[worker].rpc("my_roster_terms"), "own terms");
    const terms = own.find((r) => r.labor_org === org);
    assert.equal(terms?.default_rate, rate);
    assert.equal(terms.rate_unit, "hour");
    assert.ok(!Object.hasOwn(terms, "notes"));
    const peerTerms = must(await C[peer].rpc("my_roster_terms"), "peer terms");
    assert.ok(!peerTerms.some((r) => r.labor_org === org && r.default_rate === rate));
    for (const role of ["otherProduction", "planner", kind === "labor" ? "productionAdmin" : "laborProvider"]) {
      await checkPay(role, false);
      denied(await C[role].rpc("labor_crew", { p_labor_org: org }), /^Not found$/);
    }

    const grant = { p_org: org, p_user: recipient, p_on: true, p_reason: "E2E payroll" };
    await checkRoster(member, false, false);
    for (const role of [member, "otherProduction"]) {
      denied(await C[role].rpc("set_payroll_access", grant), /^Only a company admin can change payroll access$/);
    }
    must(await C[admin].rpc("set_payroll_access", grant), "grant payroll");
    try {
      await checkRoster(member, true, false);
      for (const column of ["default_rate", "rate_unit", "notes"]) {
        const direct = await C[member].from("labor_roster").select(column).eq("labor_org", org).eq("user_id", user);
        assert.equal(direct.error?.code, "42501", column + " direct read");
      }
      assert.equal(must(await C[member].rpc("sees_crew_pay", { p_org: W.org.production2 }), "other org"), false);
      for (const table of Object.keys(READS)) assert.equal(await rows(C[member], table), 0, table);
    } finally {
      must(await C[admin].rpc("set_payroll_access", { ...grant, p_on: false }), "revoke payroll");
    }
    await checkRoster(member, false, false);
    await checkPay(worker, true);
  });
}
