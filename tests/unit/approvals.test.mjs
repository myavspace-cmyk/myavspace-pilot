// Mobile change-order approvals (src/lib/approvals.ts, src/app/approvals) and the ship-disabled switch. Pure; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { approvalCards } from "../../src/lib/approvals.ts";
import { featureOn } from "../../src/lib/flags.ts";

const C = (id, o = {}) => ({ id, event_id: `e-${id}`, title: `Change ${id}`, details: null, status: "proposed", created_at: "2026-12-10T10:00:00Z", events: { name: `Show ${id}`, start_date: "2026-12-20" }, ...o });
const V = (change_id, rev_no, total = 100) => ({ change_id, rev_no, lines: [{ label: "Projector", qty: 1, rate: total }], subtotal: total, tax_rate: 0, total, crew_need: null, impact: null, created_at: "2026-12-11T10:00:00Z" });

test("each waiting change is paired with its LATEST revision (the one the server will accept)", () => {
  const { cards } = approvalCards([C("a")], [V("a", 1, 100), V("a", 3, 300), V("a", 2, 200)]);
  assert.equal(cards.length, 1); assert.equal(cards[0].rev.rev_no, 3); assert.equal(cards[0].rev.total, 300);
});
test("only changes waiting on the planner; a waiting change without its revision is counted, not shown priceless", () => {
  const r = approvalCards([C("a"), C("b", { status: "approved" }), C("c")], [V("a", 1), V("b", 1)]);
  assert.deepEqual(r.cards.map((x) => x.change.id), ["a"]); assert.equal(r.missingRevision, 1);
});
test("soonest show first, then oldest request; embedded event may arrive as an array", () => {
  const r = approvalCards([C("late", { events: [{ name: "Gala", start_date: "2027-01-05" }] }), C("soon2", { created_at: "2026-12-12T00:00:00Z" }), C("soon1")],
    [V("late", 1), V("soon2", 1), V("soon1", 1)]);
  assert.deepEqual(r.cards.map((x) => x.change.id), ["soon1", "soon2", "late"]); assert.equal(r.cards[2].event.name, "Gala");
});
test("ships disabled: switch is off unless MAVS_FEATURES lists the key", () => {
  const was = process.env.MAVS_FEATURES;
  delete process.env.MAVS_FEATURES; assert.equal(featureOn("change_approvals"), false);
  process.env.MAVS_FEATURES = "show_progress, change_approvals"; assert.equal(featureOn("change_approvals"), true);
  process.env.MAVS_FEATURES = "change_approvals_x"; assert.equal(featureOn("change_approvals"), false, "exact key only");
  if (was === undefined) delete process.env.MAVS_FEATURES; else process.env.MAVS_FEATURES = was;
});
test("page and action are gated; answers use the server's checked RPC with the latest revision; failures are shown", () => {
  const page = readFileSync("src/app/approvals/page.tsx", "utf8"), act = readFileSync("src/app/approvals/actions.ts", "utf8");
  assert.match(page, /if \(!featureOn\("change_approvals"\)\) notFound\(\);/); assert.match(act, /if \(!featureOn\("change_approvals"\)\) redirect\("\/"\);/);
  assert.match(act, /sb\.rpc\("respond_change", \{ p_change: v\("change"\), p_rev: Number\(v\("rev"\)\), p_action: act, p_note: v\("note"\) \}\)/);
  assert.match(page, /if \(crErr \|\| rvErr\) return shell\(<div className="flash err" role="alert" data-testid="approvals-error">/);
  assert.match(page, /Approve \{money\(r\.total\)\}/, "approve button states the amount");
  assert.match(readFileSync("src/app/approvals/approvals.css", "utf8"), /min-height:44px/, "touch targets");
  assert.doesNotMatch(page + act, /\.(insert|update|upsert|delete)\(/);
});
test("home: 'Review change' opens Approvals only when the switch is on", () => {
  assert.match(readFileSync("src/app/page.tsx", "utf8"), /href=\{a\.kind === "change" && approvalsOn \? "\/approvals" : a\.link\}/);
});
test("show page Changes: failed reads show an error, never 'No change requests yet' (bug fix, always on)", () => {
  const s = readFileSync("src/app/events/[id]/Changes.tsx", "utf8");
  assert.match(s, /if \(crErr \|\| revErr\) return \(/); assert.match(s, /data-testid="changes-error"/);
});
