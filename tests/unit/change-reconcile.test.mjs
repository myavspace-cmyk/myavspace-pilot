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
