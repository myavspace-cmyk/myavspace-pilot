// Unit tests for the show progress tracker rules (src/lib/show-progress.ts). Pure: no network, no accounts.
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { showProgress } from "../../src/lib/show-progress.ts";

const base = { eventId: "EV", today: "2026-12-14", start: "2026-12-20", end: "2026-12-21", eventStatus: "quoted",
  productionName: "Northstar Production", plannerName: "Bright Events", laborName: "Lakeside Labor",
  quotes: [], changes: [], reqs: [], offers: [], hours: [], gear: null, invoices: [] };
const P = (o) => showProgress({ role: "production", ...base, ...o });
const step = (p, k) => p.steps.find((s) => s.key === k);

test("new show: the quote is the current stage, owned by production, with the right next action", () => {
  const p = P({});
  assert.equal(p.stage, "Quote"); assert.equal(step(p, "quote").owner, "Northstar Production");
  assert.equal(p.next.action, "Build the quote"); assert.equal(p.clientApproval, "Not sent yet");
  assert.deepEqual(p.steps.map((s) => s.key), ["quote", "staffing", "gear", "showday", "hours", "billing"]);
  assert.equal(p.complete, false);
});
test("draft quote: production is told to send it; planners never hear about drafts", () => {
  assert.equal(P({ quotes: [{ status: "draft" }] }).next.action, "Send the quote to the planner");
  const pl = showProgress({ role: "planner", ...base, quotes: [], hours: null });
  assert.equal(pl.next.action, "Waiting for the production company's quote"); assert.doesNotMatch(JSON.stringify(pl), /draft/i);
});
test("sent quote waits on the planner (client approval); changes go back to production", () => {
  const p = P({ quotes: [{ status: "sent" }] });
  assert.equal(step(p, "quote").owner, "Bright Events"); assert.equal(p.clientApproval, "Waiting for approval");
  assert.equal(P({ quotes: [{ status: "changes" }] }).next.action, "Revise and resend the quote");
});
test("approved quote with open change requests: priced changes wait on the planner, new ones on production", () => {
  const a = P({ quotes: [{ status: "approved" }], changes: [{ status: "proposed" }], reqs: [{ id: "r", status: "filled", headcount: 1, labor_org: "L" }] });
  assert.equal(step(a, "quote").state, "current"); assert.equal(step(a, "quote").owner, "Bright Events");
  assert.match(a.clientApproval, /1 change awaiting approval/);
  assert.equal(P({ quotes: [{ status: "approved" }], changes: [{ status: "requested" }] }).steps[0].next, "Price the change request");
  assert.equal(step(P({ quotes: [{ status: "approved" }], changes: [{ status: "approved" }, { status: "declined" }] }), "quote").state, "done");
});
test("staffing readiness counts confirmed crew per position; filled positions count in full", () => {
  const reqs = [{ id: "a", status: "routed", headcount: 3, labor_org: "L" }, { id: "b", status: "filled", headcount: 2, labor_org: "L" }];
  const offers = [{ request_id: "a", status: "confirmed" }, { request_id: "a", status: "sent" }, { request_id: "a", status: "declined" }];
  const p = P({ quotes: [{ status: "approved" }], reqs, offers });
  assert.deepEqual(p.staffing, { have: 3, need: 5 }); assert.equal(step(p, "staffing").owner, "Lakeside Labor");
  assert.equal(p.stage, "Crew");
  const over = P({ quotes: [{ status: "approved" }], reqs: [{ id: "a", status: "routed", headcount: 1, labor_org: "L" }], offers: [{ request_id: "a", status: "confirmed" }, { request_id: "a", status: "confirmed" }] });
  assert.deepEqual(over.staffing, { have: 1, need: 1 }, "extra confirmations never exceed the headcount");
  const draft = P({ quotes: [{ status: "approved" }], reqs: [{ id: "a", status: "draft", headcount: 2, labor_org: null }] });
  assert.equal(step(draft, "staffing").owner, "Northstar Production"); assert.equal(draft.next.action, "Send open positions to a labor team");
});
test("crew requested before approval is listed as a dependency", () => {
  assert.ok(P({ quotes: [{ status: "sent" }], reqs: [{ id: "a", status: "draft", headcount: 1, labor_org: null }] }).dependencies.includes("Crew bookings wait on quote approval"));
});
test("equipment readiness only with gear access; otherwise 'managed by production' with no detail", () => {
  assert.equal(step(P({}), "gear").state, "na"); assert.equal(P({}).gearReady, null);
  const short = P({ gear: { sections: 3, empty: 0, flags: 0, units: 40, short: 2 } });
  assert.equal(step(short, "gear").detail, "2 items short"); assert.equal(short.gearReady, false);
  assert.ok(short.dependencies.some((d) => /shortages/.test(d)));
  assert.equal(P({ gear: { sections: 3, empty: 0, flags: 0, units: 40, short: 0 } }).gearReady, true);
  assert.equal(step(P({ gear: { sections: 0, empty: 0, flags: 0, units: 0, short: 0 } }), "gear").next, "Start the gear list");
});
const ready = { quotes: [{ status: "approved" }], reqs: [{ id: "a", status: "routed", headcount: 2, labor_org: "L" }],
  offers: [{ request_id: "a", status: "confirmed" }, { request_id: "a", status: "confirmed" }], gear: { sections: 1, empty: 0, flags: 0, units: 5, short: 0 } };
test("everything booked before the show: stage is Ready, show day counts down", () => {
  const p = P(ready); assert.equal(p.stage, "Ready"); assert.equal(p.next, null); assert.equal(step(p, "showday").detail, "Starts in 6 days");
  assert.equal(step(P({ ...ready, today: "2026-12-19" }), "showday").detail, "Starts tomorrow");
  assert.equal(step(P({ ...ready, today: "2026-12-21" }), "showday").state, "current");
});
test("after the show: hours, then the final invoice, then complete", () => {
  const after = { ...ready, today: "2026-12-23" };
  let p = P({ ...after, hours: [{ status: "submitted" }, { status: "approved" }] });
  assert.equal(p.stage, "Hours"); assert.equal(p.next.action, "Review submitted hours");
  assert.ok(p.dependencies.includes("Final billing usually waits for approved hours"));
  p = P({ ...after, hours: [{ status: "approved" }] });
  assert.match(step(p, "hours").detail, /1 crew member haven't entered hours/);
  p = P({ ...after, hours: [{ status: "approved" }, { status: "approved" }] });
  assert.equal(p.stage, "Billing"); assert.equal(p.next.action, "Send the final invoice");
  p = P({ ...after, hours: [{ status: "approved" }, { status: "approved" }], invoices: [{ status: "sent", kind: "final" }] });
  assert.equal(step(p, "billing").owner, "Bright Events");
  p = P({ ...after, hours: [{ status: "approved" }, { status: "approved" }], invoices: [{ status: "void", kind: "final" }, { status: "paid", kind: "final" }] });
  assert.equal(p.complete, true); assert.equal(p.stage, "Complete");
});
test("labor companies: approval comes from the show's own status, never quote or invoice details", () => {
  const p = showProgress({ role: "labor", ...base, eventStatus: "staffing", quotes: [], changes: null, invoices: null,
    reqs: [{ id: "a", status: "routed", headcount: 2, labor_org: "L" }] });
  assert.equal(step(p, "quote").detail, "Quote approved"); assert.equal(step(p, "quote").href, null);
  assert.equal(step(p, "billing").state, "na"); assert.equal(p.next.action, "Offer the open positions to crew");
  assert.doesNotMatch(JSON.stringify(p), /\$|amount|invoice sent|paid/i);
  assert.equal(step(showProgress({ role: "labor", ...base, quotes: [], changes: null, invoices: null }), "quote").detail, "Quote in progress between planner and production");
});
test("planners never see crew hours or the show-day page link", () => {
  const p = showProgress({ role: "planner", ...base, ...ready, today: "2026-12-23", hours: null });
  assert.equal(step(p, "hours").state, "na"); assert.equal(step(p, "showday").href, null);
});
test("read-only: no writes, no new status values, no stored state", () => {
  const src = readFileSync("src/lib/show-progress.ts", "utf8");
  assert.doesNotMatch(src, /\.(insert|update|upsert|delete|rpc)\(/); assert.doesNotMatch(src, /from\s+["']@\/lib\/supabase/);
  const page = readFileSync("src/app/events/[id]/page.tsx", "utf8");
  assert.match(page, /role === "production" && !isTech/, "in-house technicians don't get the tracker");
  assert.match(page, /const seesBilling = progressRole === "planner" \|\| progressRole === "production"/, "invoices and change requests only for roles RLS allows");
  assert.doesNotMatch(page.slice(page.indexOf("Show progress tracker")), /\.(insert|update|upsert|delete)\(/);
});
