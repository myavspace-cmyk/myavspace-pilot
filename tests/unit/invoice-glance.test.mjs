import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, countLabel, summarize, todayIn } from "../../src/lib/invoice-glance.ts";

const T = "2026-12-31";
const inv = (o) => ({ total: 100, status: "sent", due_date: null, paid_at: null, created_at: "2026-12-30T15:00:00Z", ...o });

test("overdue: sent and past its due date (due today is not overdue)", () => {
  const g = summarize([inv({ due_date: "2026-12-30", total: 1200 }), inv({ due_date: T, total: 50 }), inv({ due_date: "2026-11-01", total: "2255.00" })], T);
  assert.deepEqual(g.overdue, { count: 2, total: 3455 });
  assert.deepEqual(g.dueSoon, { count: 1, total: 50 });
  assert.deepEqual(g.open, { count: 3, total: 3505 });
});

test("due in the next 30 days: today through today+30; later ones are only open", () => {
  const g = summarize([inv({ due_date: addDays(T, 30) }), inv({ due_date: addDays(T, 31), total: 7 })], T);
  assert.equal(g.dueSoon.count, 1);
  assert.equal(g.open.count, 2);
  assert.equal(g.overdue.count, 0);
});

test("no due date: unpaid over 30 days counts as stale (crew invoices)", () => {
  const g = summarize([inv({ created_at: "2026-11-30T12:00:00Z" }), inv({ created_at: "2026-12-01T12:00:00Z" })], T);
  assert.deepEqual(g.stale, { count: 1, total: 100 });
});

test("paid in the last 30 days; void and draft invoices are left out", () => {
  const g = summarize([inv({ status: "paid", paid_at: "2026-12-05T20:00:00Z", total: 300 }), inv({ status: "paid", paid_at: "2026-11-15T20:00:00Z" }),
    inv({ status: "void", due_date: "2026-01-01" }), inv({ status: "draft", due_date: "2026-01-01" })], T);
  assert.deepEqual(g.paid30, { count: 1, total: 300 });
  assert.equal(g.open.count + g.overdue.count, 0);
});

test("cents add up exactly; labels read naturally", () => {
  assert.equal(summarize([inv({ total: 0.1 }), inv({ total: 0.2 })], T).open.total, 0.3);
  assert.equal(countLabel(0), "None");
  assert.equal(countLabel(1), "1 invoice");
  assert.equal(countLabel(3), "3 invoices");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.match(todayIn(), /^\d{4}-\d{2}-\d{2}$/);
  // Evening in New York is already the next day in UTC: the calendar day stays New York's.
  assert.equal(todayIn("America/New_York", new Date("2027-01-01T03:00:00Z")), "2026-12-31");
});
