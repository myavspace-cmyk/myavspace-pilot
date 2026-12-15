// Gear plan vs approved scope (src/lib/gear-scope.ts). Pure; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gearScopeCheck, gearNorm } from "../../src/lib/gear-scope.ts";

const S = (id, o) => ({ id, source: "quote", quote_id: "q2", change_id: null, line_no: null, label: id, quote_qty: null, hasGear: true, ...o });
test("gearNorm matches the database's gear_norm (trim, lower, collapse spaces)", () => {
  assert.equal(gearNorm("  Projector   PACKAGE "), "projector package"); assert.equal(gearNorm(null), "");
});
test("quote re-approved: changed quantities, changed or removed lines, superseded quote", () => {
  const r = gearScopeCheck({
    sections: [S("s1", { line_no: 1, label: "Projector package", quote_qty: 2 }), S("s2", { line_no: 2, label: "LED wall", quote_qty: 1 }),
      S("s3", { line_no: 3, label: "Wireless mics", quote_qty: 8 }), S("s4", { quote_id: "q1", line_no: 1, label: "Old quote line", quote_qty: 1 }),
      S("s5", { quote_id: "q1", line_no: 2, label: "Old, nothing planned", hasGear: false }), S("m1", { source: "manual", quote_id: null })],
    approvedQuote: { id: "q2", lines: [{ label: "projector  package", qty: 3, rate: 900 }, { label: "LED wall 3x2", qty: 1, rate: 4000 }] },
    approvedChanges: [], positionNames: [] });
  assert.deepEqual(r, [
    { kind: "qty_changed", section: "s1", label: "Projector package", was: 2, now: 3 },
    { kind: "line_changed", section: "s2", label: "LED wall", now: "LED wall 3x2" },
    { kind: "not_in_scope", section: "s3", label: "Wireless mics", why: "quote_line_removed" },
    { kind: "not_in_scope", section: "s4", label: "Old quote line", why: "quote_not_approved" }]);
});
test("changes: credit lines drafted as gear (with similar planned gear), crew lines, unapproved change, approved change with no sections", () => {
  const r = gearScopeCheck({
    sections: [S("q", { line_no: 1, label: "Second projector", quote_qty: 1 }),
      S("c1", { source: "change", quote_id: null, change_id: "ch1", line_no: 1, label: "Remove second projector", hasGear: false }),
      S("c2", { source: "change", quote_id: null, change_id: "ch1", line_no: 2, label: "A1 Audio Engineer overtime", hasGear: false }),
      S("c3", { source: "change", quote_id: null, change_id: "ch1", line_no: 3, label: "Confidence monitor", hasGear: false }),
      S("c4", { source: "change", quote_id: null, change_id: "chX", line_no: 1, label: "Lectern", hasGear: true })],
    approvedQuote: { id: "q2", lines: [{ label: "Second projector", qty: 1, rate: 500 }] },
    approvedChanges: [{ id: "ch1", title: "Room swap", lines: [{ label: "Remove second projector", qty: 1, rate: -500 }, { label: "A1 Audio Engineer overtime", qty: 2, rate: 80 }, { label: "Confidence monitor", qty: 1, rate: 75 }] },
      { id: "ch2", title: "Extra breakout", lines: [{ label: "Breakout audio kit", qty: 1, rate: 300 }, { label: "Credit", qty: 1, rate: -50 }] },
      { id: "ch3", title: "Crew only", lines: [{ label: "A1", qty: 4, rate: 70 }] }],
    positionNames: ["A1", "Audio Engineer", "V1"] });
  assert.deepEqual(r, [
    { kind: "credit_drafted", section: "c1", label: "Remove second projector", alsoPlanned: ["Second projector"] },
    { kind: "crew_line", section: "c2", label: "A1 Audio Engineer overtime" },
    { kind: "not_in_scope", section: "c4", label: "Lectern", why: "change_not_approved" },
    { kind: "change_without_gear", change: "ch2", title: "Extra breakout", lines: 1 }]);
});
test("gear page: check is gated by its own switch and is read-only", () => {
  const g = readFileSync("src/app/events/[id]/gear/page.tsx", "utf8");
  assert.match(g, /featureOn\("gear_reconciliation"\)/);
  assert.match(g, /data-testid="scope-error"/);
  const lib = readFileSync("src/lib/gear-scope.ts", "utf8");
  assert.doesNotMatch(lib, /from\(|rpc\(/, "pure: no reads or writes");
});
test("a quote discount line drafted as gear is flagged (defect A, quotes)", () => {
  const r = gearScopeCheck({ sections: [S("d", { line_no: 2, label: "Early-booking discount", quote_qty: 1, hasGear: false })],
    approvedQuote: { id: "q2", lines: [{ label: "Projector", qty: 1, rate: 900 }, { label: "Early-booking discount", qty: 1, rate: -200 }] }, approvedChanges: [], positionNames: [] });
  assert.deepEqual(r, [{ kind: "credit_drafted", section: "d", label: "Early-booking discount", alsoPlanned: [] }]);
});
