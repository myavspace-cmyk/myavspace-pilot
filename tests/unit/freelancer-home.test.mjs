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
