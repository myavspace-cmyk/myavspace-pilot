// Unit tests for the show progress tracker rules (src/lib/show-progress.ts). Pure: no network, no accounts.
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { showProgress } from "../../src/lib/show-progress.ts";

const base = { eventId: "EV", today: "2026-12-14", start: "2026-12-20", end: "2026-12-21", eventStatus: "quoted",
  productionName: "Northstar Production", plannerName: "Bright Events", laborNames: { L: "Lakeside Labor" },
  quotes: [], changes: [], reqs: [], offers: [], hours: [], gear: null, invoices: [] };
const P = (o) => showProgress({ role: "production", ...base, ...o });
const step = (p, k) => p.steps.find((s) => s.key === k);

test("new show: the quote is the current stage, owned by production, with the right next action", () => {
  const p = P({});
  assert.equal(p.stage, "Quote"); assert.equal(step(p, "quote").owner, "Northstar Production");
  assert.equal(p.next.action, "Build and send the quote"); assert.equal(p.clientApproval, "Not sent yet");
  assert.deepEqual(p.steps.map((s) => s.key), ["quote", "staffing", "gear", "showday", "hours", "billing"]);
  assert.equal(p.complete, false);
});
test("draft quote: production is told to send it; planners never hear about drafts", () => {
  assert.equal(P({ quotes: [{ status: "draft" }] }).next.action, "Send the quote to the planner");
  const pl = showProgress({ role: "planner", ...base, quotes: [], hours: null });
  assert.equal(pl.next.action, "Build and send the quote"); assert.equal(pl.next.owner, "Northstar Production"); assert.doesNotMatch(JSON.stringify(pl), /draft/i);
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
test("staffing readiness counts confirmed crew per position", () => {
  const reqs = [{ id: "a", status: "routed", headcount: 3, labor_org: "L" }, { id: "b", status: "filled", headcount: 2, labor_org: "L" }];
  const offers = [{ request_id: "a", status: "confirmed" }, { request_id: "a", status: "sent" }, { request_id: "a", status: "declined" }];
  const p = P({ quotes: [{ status: "approved" }], reqs, offers });
  assert.deepEqual(p.staffing, { have: 1, need: 5, unit: "confirmed" }, "'filled' alone doesn't count: only confirmed bookings");
  assert.equal(step(p, "staffing").owner, "Lakeside Labor");
  assert.equal(p.stage, "Crew");
  const over = P({ quotes: [{ status: "approved" }], reqs: [{ id: "a", status: "routed", headcount: 1, labor_org: "L" }], offers: [{ request_id: "a", status: "confirmed" }, { request_id: "a", status: "confirmed" }] });
  assert.deepEqual(over.staffing, { have: 1, need: 1, unit: "confirmed" }, "extra confirmations never exceed the headcount");
  const draft = P({ quotes: [{ status: "approved" }], reqs: [{ id: "a", status: "draft", headcount: 2, labor_org: null }] });
  assert.equal(step(draft, "staffing").owner, "Northstar Production"); assert.equal(draft.next.action, "Send open positions to a labor team");
});
test("crew requested before approval is listed as a dependency", () => {
  assert.ok(P({ quotes: [{ status: "sent" }], reqs: [{ id: "a", status: "draft", headcount: 1, labor_org: null }] }).dependencies.includes("Crew bookings wait on quote approval"));
});
test("equipment readiness only with gear access; otherwise 'managed by production' with no detail", () => {
  assert.equal(step(P({}), "gear").state, "na"); assert.equal(P({}).gearList, null);
  const short = P({ gear: { sections: 3, empty: 0, flags: 0, units: 40, short: 2 } });
  assert.equal(step(short, "gear").detail, "2 items short"); assert.equal(short.gearList, "open");
  assert.ok(short.dependencies.some((d) => /shortages/.test(d)));
  assert.equal(P({ gear: { sections: 3, empty: 0, flags: 0, units: 40, short: 0 } }).gearList, "ready");
  assert.equal(step(P({ gear: { sections: 0, empty: 0, flags: 0, units: 0, short: 0 } }), "gear").next, "Start the gear list if this show needs gear");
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
  assert.match(step(p, "hours").detail, /1 crew member haven't entered hours/); assert.equal(p.next.action, "Crew to submit or correct hours");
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
  assert.equal(step(p, "billing").state, "na"); assert.equal(p.next.action, "Confirm the remaining crew");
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
  assert.match(page, /const progressRole = featureOn\("show_progress"\) \? engineRole : null;/, "ships disabled: off unless MAVS_FEATURES lists show_progress");
  assert.match(page, /const progressRole = featureOn\("show_progress"\) \? engineRole : null;/, "ships disabled");
  assert.match(page, /const seesBilling = progressRole === "planner" \|\| progressRole === "production"/, "invoices and change requests only for roles RLS allows");
  assert.doesNotMatch(page.slice(page.indexOf("Show progress tracker")), /\.(insert|update|upsert|delete)\(/);
});

// ---- Engineering-clearance regression tests (director checklist, Dec 14) ----
const approvedQ = { quotes: [{ status: "approved" }] };
test("multiple labor companies: the open positions' companies own the next action, by name", () => {
  const reqs = [{ id: "a", status: "routed", headcount: 2, labor_org: "L" }, { id: "b", status: "routed", headcount: 2, labor_org: "M" }, { id: "c", status: "routed", headcount: 1, labor_org: "N" }];
  const offers = [{ request_id: "a", status: "confirmed" }, { request_id: "a", status: "confirmed" }, { request_id: "c", status: "confirmed" }];
  const p = P({ ...approvedQ, reqs, offers, laborNames: { L: "Lakeside Labor", M: "Metro Crew", N: "North Hands" } });
  assert.equal(p.next.owner, "Metro Crew", "only the company that still has open positions"); assert.deepEqual(p.staffing, { have: 3, need: 5, unit: "confirmed" });
  const two = P({ ...approvedQ, reqs, offers: offers.slice(0, 1), laborNames: { L: "Lakeside Labor", M: "Metro Crew", N: "North Hands" } });
  assert.equal(two.next.owner, "Lakeside Labor, Metro Crew, North Hands");
});
test("labor company view counts only the positions and bookings it can see", () => {
  const p = showProgress({ role: "labor", ...base, eventStatus: "staffing", quotes: [], changes: null, invoices: null, laborNames: { L: "Lakeside Labor" },
    reqs: [{ id: "a", status: "routed", headcount: 2, labor_org: "L" }], offers: [{ request_id: "a", status: "confirmed" }] });
  assert.deepEqual(p.staffing, { have: 1, need: 2, unit: "confirmed" }); assert.equal(p.next.owner, "Lakeside Labor");
});
test("planners (no access to bookings) see filled positions, never a false '0 confirmed'", () => {
  const reqs = [{ id: "a", status: "filled", headcount: 3, labor_org: "L" }, { id: "b", status: "routed", headcount: 2, labor_org: "L" }];
  const p = showProgress({ role: "planner", ...base, ...approvedQ, reqs, offers: [], hours: null });
  assert.deepEqual(p.staffing, { have: 3, need: 5, unit: "positions" }); assert.match(step(p, "staffing").detail, /3 of 5 crew in fully staffed positions/);
  assert.doesNotMatch(step(p, "staffing").detail, /confirmed/);
  const full = showProgress({ role: "planner", ...base, ...approvedQ, reqs: [reqs[0]], offers: [], hours: null });
  assert.equal(step(full, "staffing").state, "done"); assert.match(step(full, "staffing").detail, /All 3 crew positions filled/);
});
test("crew cancellation: an 'unavailable' booking reopens the position and isn't counted", () => {
  const reqs = [{ id: "a", status: "routed", headcount: 2, labor_org: "L" }];
  const p = P({ ...approvedQ, reqs, offers: [{ request_id: "a", status: "confirmed" }, { request_id: "a", status: "unavailable" }] });
  assert.deepEqual(p.staffing, { have: 1, need: 2, unit: "confirmed" }); assert.equal(step(p, "staffing").state, "current");
  // a stale 'filled' (e.g. headcount raised later) can't overstate readiness for production
  const stale = P({ ...approvedQ, reqs: [{ id: "a", status: "filled", headcount: 3, labor_org: "L" }], offers: [{ request_id: "a", status: "confirmed" }] });
  assert.equal(stale.staffing.have, 1);
  // hours after the show only expect timesheets from confirmed crew
  const after = P({ ...approvedQ, reqs, today: "2026-12-23", offers: [{ request_id: "a", status: "confirmed" }, { request_id: "a", status: "unavailable" }], hours: [{ status: "approved" }] });
  assert.equal(step(after, "hours").state, "done");
});
test("pending call changes keep crew from showing as ready", () => {
  const p = P({ ...approvedQ, reqs: [{ id: "a", status: "filled", headcount: 1, labor_org: "L" }], offers: [{ request_id: "a", status: "confirmed", change_pending: true }] });
  assert.equal(step(p, "staffing").state, "current"); assert.equal(p.next.action, "Crew to accept the changed call");
  assert.ok(p.dependencies.includes("1 crew call change not yet accepted"));
});
test("shows that need no crew and no gear: never stuck, never 'not ready', can complete", () => {
  const g0 = { sections: 0, empty: 0, flags: 0, units: 0, short: 0 };
  const pre = P({ ...approvedQ, gear: g0 });
  assert.equal(pre.stage, "Ready"); assert.equal(pre.staffing, null); assert.equal(pre.gearList, "none");
  assert.equal(step(pre, "staffing").state, "todo"); assert.equal(pre.next, null);
  const post = P({ ...approvedQ, gear: g0, today: "2026-12-23", invoices: [{ status: "paid", kind: "final" }] });
  assert.equal(post.complete, true); assert.equal(step(post, "staffing").state, "na"); assert.equal(step(post, "gear").state, "na");
});
test("post-approval change requests: requested/revisions -> production prices; proposed -> planner approves", () => {
  for (const [st, owner, act] of [["requested", "Northstar Production", "Price the change request"], ["revisions", "Northstar Production", "Price the change request"], ["proposed", "Bright Events", "Approve or decline the priced change"]]) {
    const p = P({ ...approvedQ, changes: [{ status: st }] }); assert.equal(p.next.owner, owner, st); assert.equal(p.next.action, act, st);
  }
  assert.equal(P({ ...approvedQ, changes: [{ status: "declined" }] }).steps[0].state, "done");
});
test("next action is the same, with its owner, for every role that sees the step", () => {
  const reqs = [{ id: "a", status: "routed", headcount: 2, labor_org: "L" }];
  for (const role of ["production", "planner"]) {
    const p = showProgress({ role, ...base, ...approvedQ, reqs, offers: [], hours: role === "planner" ? null : [] });
    assert.equal(p.next.action, "Confirm the remaining crew", role); assert.equal(p.next.owner, "Lakeside Labor", role);
  }
});
test("billing uses the most advanced final invoice; void ones are ignored", () => {
  const after = { ...ready, today: "2026-12-23", hours: [{ status: "approved" }, { status: "approved" }] };
  assert.equal(step(P({ ...after, invoices: [{ status: "draft", kind: "final" }, { status: "sent", kind: "final" }] }), "billing").detail, "Final invoice sent");
  assert.equal(step(P({ ...after, invoices: [{ status: "void", kind: "final" }] }), "billing").detail, "No final invoice yet");
});
test("no disclosure: labor and planner outputs contain no amounts, pay, drafts or crew hours", () => {
  const lab = showProgress({ role: "labor", ...base, eventStatus: "approved", quotes: [], changes: null, invoices: null,
    reqs: [{ id: "a", status: "routed", headcount: 1, labor_org: "L" }], offers: [{ request_id: "a", status: "confirmed" }] });
  const pl = showProgress({ role: "planner", ...base, ...approvedQ, reqs: [{ id: "a", status: "routed", headcount: 1, labor_org: "L" }], offers: [], hours: null, today: "2026-12-23" });
  for (const out of [JSON.stringify(lab), JSON.stringify(pl)]) assert.doesNotMatch(out, /\$|pay_rate|amount|draft|timesheet/i);
  assert.equal(step(pl, "hours").state, "na"); assert.equal(step(lab, "billing").state, "na"); assert.equal(step(lab, "quote").href, null);
});
test("failed or incomplete reads: the page shows an error, never a partial tracker", () => {
  const page = readFileSync("src/app/events/[id]/page.tsx", "utf8");
  const err = page.slice(page.indexOf("const progressError"), page.indexOf("const progress ="));
  for (const q of ["quotes.error", "reqs.error", "offers.error", "invQ?.error", "chgQ?.error", "worked.error", "seesGearErr", "gearSecs?.error", "gearLines?.error", "gearAvail?.error"])
    assert.ok(err.includes(q), `${q} fails the tracker closed`);
  assert.match(page, /progressRole && !progress && <div[^>]*data-testid="progress-error"/);
  assert.match(page, /offers: progressRole === "planner" \? \[\]/, "planners' (inaccessible) bookings are never passed in");
});

test("planner readiness: counts only, no next action or link, no shortages; absent = unchanged view; never used for other roles", () => {
  const pl = (rd, o = {}) => showProgress({ role: "planner", ...base, hours: null, readiness: rd, ...o });
  assert.equal(step(pl(null), "gear").detail, "Managed by the production company");
  const none = step(pl({ gear: "none", sections: 0, readySections: 0 }), "gear");
  assert.deepEqual([none.state, none.detail, none.next, none.href, none.owner], ["todo", "No gear list yet", null, null, "Northstar Production"]);
  const prep = step(pl({ gear: "preparing", sections: 5, readySections: 3 }), "gear");
  assert.deepEqual([prep.state, prep.detail, prep.next, prep.href], ["current", "Gear being prepared · 3 of 5 sections ready", null, null]);
  assert.equal(step(pl({ gear: "ready", sections: 5, readySections: 5 }), "gear").state, "done");
  assert.equal(step(pl({ gear: "loaded", sections: 5, readySections: 5 }), "gear").detail, "Gear loaded");
  assert.doesNotMatch(JSON.stringify(pl({ gear: "preparing", sections: 5, readySections: 3 })), /short|\$|Warehouse/);
  assert.equal(step(P({ readiness: { gear: "ready", sections: 1, readySections: 1 } }), "gear").detail, "Managed by the production company", "production ignores it");
});
test("planner readiness wiring: own switch; missing function falls back; other errors show the error", () => {
  const pg = readFileSync("src/app/events/[id]/page.tsx", "utf8");
  assert.match(pg, /progressRole === "planner" && featureOn\("planner_readiness"\) \? await sb\.rpc\("event_readiness"/);
  assert.match(pg, /\["PGRST202", "42883"\]/);
  assert.match(pg, /progressRole && !progressError && !rdErr && todayStr/);
});
