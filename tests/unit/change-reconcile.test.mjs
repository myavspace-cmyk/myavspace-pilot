// Change-order and billing reconciliation (src/lib/change-reconcile.ts). Pure; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { revisionDiff, hoursReconciliation } from "../../src/lib/change-reconcile.ts";

test("revision diff: added, removed and changed lines matched by name; amounts and total delta", () => {
  const prev = { lines: [{ label: "Projector package", qty: 1, rate: 900 }, { label: "V1 Video Engineer", qty: 10, rate: 55 }, { label: "Cables", qty: 4, rate: 10 }], total: 1490 };
  const cur = { lines: [{ label: "projector  package", qty: 1, rate: 1000 }, { label: "V1 Video Engineer", qty: 10, rate: 55 }, { label: "Confidence monitor", qty: 2, rate: 75 }], total: 1700 };
  const d = revisionDiff(prev, cur);
  assert.deepEqual(d.lines.map((l) => [l.kind, l.label, l.amountDelta]), [["changed", "projector  package", 100], ["added", "Confidence monitor", 150], ["removed", "Cables", -40]]);
  assert.equal(d.totalDelta, 210);
  assert.deepEqual(revisionDiff(prev, prev).lines, []);
});
test("hours: client-approved vs booked vs worked; change-order positions covered only for the hours the change priced", () => {
  const r = hoursReconciliation({
    reqs: [{ id: "r1", hours: 10, change_id: null }, { id: "r2", hours: 8, change_id: "c1" }, { id: "r3", hours: 10, change_id: "c9" }],
    offers: [{ id: "o1", request_id: "r1", status: "confirmed", hours: 12, confirmed_hours: 12 },   // call change +2
      { id: "o2", request_id: "r1", status: "confirmed", hours: null, confirmed_hours: null },          // as requested
      { id: "o3", request_id: "r2", status: "confirmed", hours: 9, confirmed_hours: 9 },               // approved change c1 priced 8 h; +1 by call change
      { id: "o4", request_id: "r3", status: "confirmed", hours: 11, confirmed_hours: 11 },             // change c9 declined: not client-approved at all
      { id: "o5", request_id: "r1", status: "declined", hours: 20, confirmed_hours: null },
      { id: "o6", request_id: "r1", status: "unavailable", hours: 14, confirmed_hours: 14 },
      { id: "o7", request_id: "gone", status: "confirmed", hours: 5, confirmed_hours: 5 }],           // position unreadable
    worked: [{ offer_id: "o1", hours: 13, status: "approved" }, { offer_id: "o2", hours: 9.5, status: "approved" },
      { offer_id: "o3", hours: 9, status: "submitted" }, { offer_id: "o4", hours: 2, status: "correction" }],
    approvedChanges: new Set(["c1"]) });
  assert.deepEqual(r, { bookedCrew: 4, scheduled: 38, clientApproved: 28, coveredByChanges: 8, callChangeExtra: 4, booked: 42,
    workedApproved: 22.5, workedPending: 9, workedReturned: 2, beyondBooked: 1, missing: 1 });
});
test("no double counting: a change-order position's priced hours count once; call-change hours on it are extra, not covered", () => {
  const r = hoursReconciliation({ reqs: [{ id: "c", hours: 8, change_id: "ok" }], offers: [{ id: "o", request_id: "c", status: "confirmed", hours: 10, confirmed_hours: 10 }],
    worked: [], approvedChanges: new Set(["ok"]) });
  assert.deepEqual([r.clientApproved, r.coveredByChanges, r.callChangeExtra], [8, 8, 2]);
});
test("cancelled or pending change orders: their positions are not client-approved", () => {
  const r = hoursReconciliation({ reqs: [{ id: "c", hours: 8, change_id: "pending" }], offers: [{ id: "o", request_id: "c", status: "confirmed", hours: 8, confirmed_hours: 8 }],
    worked: [], approvedChanges: new Set() });
  assert.deepEqual([r.clientApproved, r.coveredByChanges, r.callChangeExtra], [0, 0, 0]);
});
test("multiple revisions: the diff compares the two latest; reconciliation depends only on approval, not revision count", () => {
  const d = revisionDiff({ lines: [{ label: "A", qty: 1, rate: 100 }], total: 100 }, { lines: [{ label: "A", qty: 2, rate: 100 }], total: 200 });
  assert.deepEqual([d.lines[0].kind, d.totalDelta], ["changed", 100]);
});
test("no bookings: zeros (the panel hides itself); call changes that shorten a call never count as extra", () => {
  const r = hoursReconciliation({ reqs: [{ id: "r1", hours: 10, change_id: null }], offers: [{ id: "o1", request_id: "r1", status: "confirmed", hours: 8, confirmed_hours: 8 }], worked: [], approvedChanges: new Set() });
  assert.equal(r.callChangeExtra, 0); assert.equal(r.booked, 8);
});
test("gated, production only, read-only, fails closed; diff gated", () => {
  const m = readFileSync("src/app/events/[id]/money/page.tsx", "utf8");
  assert.match(m, /const reconOn = prod && featureOn\("change_reconciliation"\);/);
  assert.match(m, /\{reconErr && <div className="flash err small" role="alert" data-testid="recon-error">/);
  assert.doesNotMatch(m, /include them in the final invoice/i, "never suggests billing unapproved hours");
  assert.match(m, /can be billed to the client only after the planner approves a change order/);
  assert.match(m, /They are not client approval: only the quote and approved change orders are/);
  assert.match(readFileSync("src/app/events/[id]/Changes.tsx", "utf8"), /\{featureOn\("change_reconciliation"\) && mine\[1\] && \(\(\) => \{/);
  assert.doesNotMatch(readFileSync("src/lib/change-reconcile.ts", "utf8"), /\.(insert|update|upsert|delete|rpc)\(/);
});

import { productionCosts, laborInvoiceComparison, compensationLedger } from "../../src/lib/change-reconcile.ts";
test("ledger 2: booked rentals only; unpriced counted not zeroed; hidden labor invoices reported as unknown", () => {
  const rentals = [{ status: "accepted", quote_total: 1200 }, { status: "returned", quote_total: 300.5 }, { status: "delivered", quote_total: null },
    { status: "quoted", quote_total: 999 }, { status: "declined", quote_total: 50 }];
  const inv = [{ id: "a", number: "LI-1", status: "sent", total: 1000, lines: [] }, { id: "b", number: "LI-2", status: "paid", total: 400, lines: [] },
    { id: "c", number: "LI-3", status: "void", total: 9999, lines: [] }];
  assert.deepEqual(productionCosts({ rentals, laborInvoices: inv }),
    { rentals: 1500.5, rentalsBooked: 3, rentalsUnpriced: 1, labor: 1400, laborOpen: 1000, known: 2900.5, complete: false });
  const hidden = productionCosts({ rentals: [], laborInvoices: null });
  assert.equal(hidden.labor, null); assert.equal(hidden.complete, false);
});
test("ledger 3: billed vs worked now vs client-approved; minimum call, corrections after billing, duplicates, voids ignored", () => {
  const h = { reqs: [{ id: "r1", hours: 10, change_id: null }, { id: "r2", hours: 8, change_id: "c1" }, { id: "r3", hours: 6, change_id: "c9" }],
    offers: [{ id: "o1", request_id: "r1", status: "confirmed", hours: 12, confirmed_hours: 12 }, { id: "o2", request_id: "r2", status: "confirmed", hours: 8, confirmed_hours: 8 },
      { id: "o3", request_id: "r3", status: "confirmed", hours: 6, confirmed_hours: 6 }, { id: "o4", request_id: "r1", status: "confirmed", hours: 3, confirmed_hours: 3 }],
    worked: [{ offer_id: "o1", hours: 12, status: "approved" }, { offer_id: "o2", hours: 7, status: "approved" }, { offer_id: "o3", hours: 6, status: "correction" },
      { offer_id: "o4", hours: 3, status: "approved" }],
    approvedChanges: new Set(["c1"]) };
  const inv = [
    { id: "a", number: "LI-1", status: "sent", total: 0, lines: [{ offer_id: "o1", hours: 12, qty: 12, amount: 0 }, { offer_id: "o2", hours: 8, qty: 8, amount: 0 }, { amount: 40 }] },
    { id: "b", number: "LI-2", status: "paid", total: 0, lines: [{ offer_id: "o3", hours: 6, qty: 6, amount: 0 }, { offer_id: "o4", hours: 3, qty: 5, amount: 0 }] },
    { id: "c", number: "LI-3", status: "sent", total: 0, lines: [{ offer_id: "o1", hours: 12, qty: 12, amount: 0 }] },
    { id: "d", number: "LI-4", status: "void", total: 0, lines: [{ offer_id: "o2", hours: 8, qty: 8, amount: 0 }] }];
  const r = laborInvoiceComparison(h, inv);
  // o1 12 > 10 approved (+2, twice: LI-1 and duplicate LI-3), o3 6 on a declined change (+6), o4 5 of 10 ok
  assert.deepEqual(r, { shifts: 5, billedHours: 43, minimumHours: 2, beyondClient: 10, notApprovedNow: ["LI-2"], changedSince: ["LI-1"],
    duplicate: ["LI-1 + LI-3"], unknownShift: [] });
});
test("ledger 4: billed for crew vs crew pay (hour and day rates); missing pay counted, not zero; extras separate", () => {
  const r = compensationLedger({
    invoices: [{ id: "a", number: "LI-1", status: "sent", total: 0, lines: [{ offer_id: "o1", hours: 10, qty: 10, amount: 650 }, { offer_id: "o2", hours: 8, qty: 8, amount: 520 },
      { offer_id: "o3", hours: 4, qty: 4, amount: 260 }, { amount: 40 }] }, { id: "v", number: "LI-9", status: "void", total: 0, lines: [{ offer_id: "o1", amount: 999 }] }],
    pay: [{ offer_id: "o1", pay_rate: 45, pay_unit: "hour" }, { offer_id: "o2", pay_rate: 350, pay_unit: "day" }, { offer_id: "o3", pay_rate: 40, pay_unit: "week" }],
    worked: [{ offer_id: "o1", hours: 10, status: "approved" }, { offer_id: "o2", hours: 8, status: "approved" }],
    unbilled: [{ hours: 6 }, { hours: 2.5 }] });
  assert.deepEqual(r, { billed: 1470, billedCrew: 1170, crewPay: 800, difference: 370, otherCharges: 40, shifts: 3, noPay: 1, unbilledShifts: 2, unbilledHours: 8.5 });
});
test("ledger gating: costs need the switch + labor coordinator; crew-pay ledger needs the switch + labor admin; planners never", () => {
  const money = readFileSync("src/app/events/[id]/money/page.tsx", "utf8"), bill = readFileSync("src/app/events/[id]/bill/page.tsx", "utf8");
  assert.match(money, /const reconOn = prod && featureOn\("change_reconciliation"\)/);
  assert.match(money, /reconOn && !reconErr && ev\?\.production_org \? await sb\.rpc\("is_labor_coordinator"/);
  assert.match(money, /const costs = coord && !costErr \?/);
  assert.doesNotMatch(money, /offer_pay/, "production never reads technician pay");
  assert.match(bill, /featureOn\("change_reconciliation"\) \? labs\.filter\(\(l\) => l\.role === "admin"\)/);
  assert.match(bill, /data-testid="comp-error"/);
});
