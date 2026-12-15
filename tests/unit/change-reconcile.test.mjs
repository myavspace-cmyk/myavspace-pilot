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
test("hours: requested vs booked after call changes vs worked; approved-change positions counted as already priced", () => {
  const r = hoursReconciliation({
    reqs: [{ id: "r1", hours: 10, change_id: null }, { id: "r2", hours: 8, change_id: "c1" }, { id: "r3", hours: 10, change_id: "c9" }],
    offers: [{ id: "o1", request_id: "r1", status: "confirmed", hours: 12, confirmed_hours: 12 },   // call change +2
      { id: "o2", request_id: "r1", status: "confirmed", hours: null, confirmed_hours: null },          // as requested
      { id: "o3", request_id: "r2", status: "confirmed", hours: 9, confirmed_hours: 9 },               // from approved change c1: priced
      { id: "o4", request_id: "r3", status: "confirmed", hours: 11, confirmed_hours: 11 },             // change c9 NOT approved: +1 unpriced
      { id: "o5", request_id: "r1", status: "declined", hours: 20, confirmed_hours: null },
      { id: "o6", request_id: "r1", status: "unavailable", hours: 14, confirmed_hours: 14 }],
    worked: [{ offer_id: "o1", hours: 13, status: "approved" }, { offer_id: "o2", hours: 9.5, status: "approved" }, { offer_id: "o3", hours: 9, status: "submitted" }],
    approvedChanges: new Set(["c1"]) });
  assert.deepEqual(r, { bookedCrew: 4, scheduled: 38, callChangeExtra: 3, coveredByChanges: 9, booked: 42, workedApproved: 22.5, workedPending: 9, beyondBooked: 1 });
});
test("no bookings: zeros (the panel hides itself); call changes that shorten a call never count as extra", () => {
  const r = hoursReconciliation({ reqs: [{ id: "r1", hours: 10, change_id: null }], offers: [{ id: "o1", request_id: "r1", status: "confirmed", hours: 8, confirmed_hours: 8 }], worked: [], approvedChanges: new Set() });
  assert.equal(r.callChangeExtra, 0); assert.equal(r.booked, 8);
});
test("gated, production only, read-only, fails closed; diff gated", () => {
  const m = readFileSync("src/app/events/[id]/money/page.tsx", "utf8");
  assert.match(m, /const reconOn = prod && featureOn\("change_reconciliation"\);/);
  assert.match(m, /\{reconErr && <div className="flash err small" role="alert" data-testid="recon-error">/);
  assert.match(readFileSync("src/app/events/[id]/Changes.tsx", "utf8"), /\{featureOn\("change_reconciliation"\) && mine\[1\] && \(\(\) => \{/);
  assert.doesNotMatch(readFileSync("src/lib/change-reconcile.ts", "utf8"), /\.(insert|update|upsert|delete|rpc)\(/);
});
