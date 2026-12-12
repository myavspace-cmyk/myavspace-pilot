// Unit tests for the freelancer dashboard rules (src/lib/freelancer-home.ts). No network, no accounts.
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { showFreelancerHome, effectiveCall, quizActions } from "../../src/lib/freelancer-home.ts";

test("only independent freelancers get the freelancer dashboard", () => {
  assert.equal(showFreelancerHome({ isFreelancer: true, memberships: [] }), true);
  assert.equal(showFreelancerHome({ isFreelancer: true, memberships: [{}] }), false, "dual role keeps the shared home");
  assert.equal(showFreelancerHome({ isFreelancer: false, memberships: [] }), false, "not on a roster");
  assert.equal(showFreelancerHome({ isFreelancer: true, memberships: [], membershipsError: true }), false, "membership lookup failed: fall back");
});

const req = { call_time: "07:00:00", hours: 10 };
test("effective call: no pending change uses the offer, then the request", () => {
  assert.deepEqual(effectiveCall({ call_time: "06:30:00", hours: 8, location: "Hall B", change_pending: false }, req, null),
    { time: "06:30:00", hours: 8, location: "Hall B", known: true });
  assert.deepEqual(effectiveCall({ call_time: null, hours: null, location: null, change_pending: false }, req, null),
    { time: "07:00:00", hours: 10, location: null, known: true });
});
test("effective call: a pending change shows the call the freelancer agreed to, not the unanswered revision", () => {
  const change = { prev_call: "07:00:00", prev_hours: 10, prev_location: "Hall A", new_call: "05:00:00", new_hours: 12, new_location: "Hall C", reason: "load-in moved" };
  assert.deepEqual(effectiveCall({ call_time: "05:00:00", hours: 12, location: "Hall C", change_pending: true }, req, change),
    { time: "07:00:00", hours: 10, location: "Hall A", known: true });
  assert.deepEqual(effectiveCall({ call_time: "05:00:00", hours: 12, location: "Hall C", change_pending: true }, req, null),
    { time: null, hours: null, location: null, known: false }, "change row unreadable: unknown, never the revision");
});

const q = (o) => ({ position_id: "p1", acronym: "A1", questions: 20, passed_at: null, next_try: null, last_at: null, evaluated_at: null, ...o });
test("quiz actions match the Quiz page", () => {
  assert.deepEqual(quizActions(q({})).take, { href: "/quiz/p1", label: "Take quiz" });
  assert.equal(quizActions(q({ last_at: "2026-12-01" })).take.label, "Try again");
  assert.equal(quizActions(q({ next_try: "2026-12-20T00:00:00Z" })).take, null, "waiting for a retry");
  assert.equal(quizActions(q({ next_try: "2026-12-20T00:00:00Z" })).retryOn, "2026-12-20T00:00:00Z");
  assert.equal(quizActions(q({ passed_at: "2026-12-02" })).take, null);
  assert.equal(quizActions(q({ passed_at: "2026-12-02" })).status, "Quiz passed");
  assert.equal(quizActions(q({ questions: 0 })).take, null, "no questions yet");
  assert.equal(quizActions(q({ evaluated_at: "2026-12-03" })).evaluate, null);
  assert.equal(quizActions(q({ evaluated_at: "2026-12-03" })).status, "Evaluated");
  assert.equal(quizActions(q({})).study, "/quiz/p1/study");
  assert.equal(quizActions(q({})).evaluate, "/quiz/p1/evaluate");
});

import { upcomingCalls, waitingOffers, platformToday } from "../../src/lib/freelancer-home.ts";
const row = (status, date, time = null) => ({ status, date, time });
test("next call: today's call stays listed all day (in progress), yesterday's does not; soonest first", () => {
  const r = upcomingCalls([row("confirmed", "2026-12-13", "09:00"), row("confirmed", "2026-12-12", "06:00"), row("confirmed", "2026-12-11", "22:00"), row("sent", "2026-12-12")], "2026-12-12");
  assert.deepEqual(r.map((x) => x.date), ["2026-12-12", "2026-12-13"]);
  assert.equal(upcomingCalls([row("confirmed", "2026-12-12", "23:00"), row("confirmed", "2026-12-12", "05:00")], "2026-12-12")[0].time, "05:00");
});
test("offers: every offer waiting for an answer is kept, including past-dated ones", () => {
  const r = waitingOffers([row("sent", "2026-12-10"), row("confirmed", "2026-12-14"), row("sent", "2026-12-15"), row("declined", "2026-12-16")], "2026-12-12");
  assert.deepEqual(r.map((x) => x.date), ["2026-12-10", "2026-12-15"]);
});
test("platform date: pilot_today when it loads; Chicago date (not UTC) when it fails or is malformed", () => {
  assert.deepEqual(platformToday({ data: "2026-12-12", error: null }), { today: "2026-12-12", fallback: false });
  const lateEvening = new Date("2026-12-13T03:30:00Z"); // 9:30 PM Dec 12 in Chicago, already Dec 13 in UTC
  assert.deepEqual(platformToday({ data: null, error: { message: "x" } }, lateEvening), { today: "2026-12-12", fallback: true });
  assert.deepEqual(platformToday({ data: "garbage", error: null }, lateEvening), { today: "2026-12-12", fallback: true });
  assert.deepEqual(platformToday({ data: "2026-12-12", error: { message: "x" } }, lateEvening).fallback, true);
  const summer = new Date("2026-07-01T04:59:00Z"); // 11:59 PM Jun 30 CDT
  assert.equal(platformToday({ data: null, error: {} }, summer).today, "2026-06-30");
});
