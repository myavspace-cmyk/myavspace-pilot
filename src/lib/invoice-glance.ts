// "At a glance" invoice summaries (owner request, 2026-12-31: Wave-style overview, our own design). Pure, unit-tested
// (tests/unit/invoice-glance.test.mjs). Read-only: summarizes invoices the page already loaded; nothing is stored.
// Dates: invoices carry calendar due dates, so "today" is the pilot's calendar day in US Eastern time.

export type GlanceInvoice = { total: number | string | null; status: string; due_date?: string | null; paid_at?: string | null; created_at?: string | null };
export type Tally = { count: number; total: number };
export type Glance = { open: Tally; overdue: Tally; dueSoon: Tally; stale: Tally; paid30: Tally };

export const PILOT_TZ = "America/New_York";
export const todayIn = (tz = PILOT_TZ, now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: tz });
export function addDays(day: string, n: number): string {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const dayOf = (ts: string | null | undefined, tz = PILOT_TZ) => (ts ? new Date(ts).toLocaleDateString("en-CA", { timeZone: tz }) : null);
const add = (t: Tally, v: number | string | null) => { t.count += 1; t.total = Math.round((t.total + (Number(v) || 0)) * 100) / 100; };

/** open: sent and unpaid; overdue: open and past its due date; dueSoon: open and due within the next 30 days (today
 *  included); stale: open, no due date, sent more than 30 days ago; paid30: paid in the last 30 days. Void and draft
 *  invoices are left out. */
export function summarize(list: GlanceInvoice[], today = todayIn()): Glance {
  const g: Glance = { open: { count: 0, total: 0 }, overdue: { count: 0, total: 0 }, dueSoon: { count: 0, total: 0 }, stale: { count: 0, total: 0 }, paid30: { count: 0, total: 0 } };
  const in30 = addDays(today, 30), ago30 = addDays(today, -30);
  for (const i of list) {
    if (i.status === "sent") {
      add(g.open, i.total);
      if (i.due_date && i.due_date < today) add(g.overdue, i.total);
      else if (i.due_date && i.due_date <= in30) add(g.dueSoon, i.total);
      else if (!i.due_date) { const c = dayOf(i.created_at); if (c && c < ago30) add(g.stale, i.total); }
    } else if (i.status === "paid") {
      const p = dayOf(i.paid_at);
      if (p && p >= ago30) add(g.paid30, i.total);
    }
  }
  return g;
}

/** "3 invoices" / "1 invoice" / "None". */
export const countLabel = (n: number, what = "invoice") => (n === 0 ? "None" : `${n} ${what}${n === 1 ? "" : "s"}`);
