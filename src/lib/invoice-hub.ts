// The Invoices page (/billing for companies, /invoices for freelancers): one list from every kind of invoice.
// Pure rules, unit-tested (tests/unit/invoice-hub.test.mjs). Nothing here grants access: the rows come from the same
// permission-checked queries as before. Days are US Eastern calendar days, like the rest of the pilot's money pages.
import { todayIn } from "./invoice-glance";

export type Dir = "in" | "out";
export type HubSource = "client" | "labor" | "crew" | "outside" | "doc";
export type HubLine = { label: string; qty: number; rate: number; amount: number };
export type HubInvoice = { id: string; source: HubSource; dir: Dir; number: string; who: string; what: string; total: number; owed: number; status: string;
  due: string | null; issued: string | null; paid: string | null; open: string; pdf: string; lines?: HubLine[]; notes?: string | null; paidNote?: string | null;
  /** What this person may do with it. The database checks again. */ act?: "pay-crew" | "pay-labor" | "void-crew" | "void-labor" | "record" | "how"; href?: string };

export const SHOWS = ["open", "late", "paid", "all"] as const;
export type Show = (typeof SHOWS)[number];
export const SHOW_LABEL: Record<Show, string> = { open: "Open", late: "Late", paid: "Paid", all: "All" };
const cents = (n: number) => Math.round(n * 100) / 100;
export const sum = (l: number[]) => cents(l.reduce((a, n) => a + (Number(n) || 0), 0));
export const dayOf = (ts: string | null | undefined): string | null => (!ts ? null : /^\d{4}-\d{2}-\d{2}$/.test(ts) ? ts : todayIn(undefined, new Date(ts)));
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
const short = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

/** Plain status. An open invoice is late once its due day has passed; with no due date, after 30 days. */
export function stateOf(i: HubInvoice, today: string): { text: string; tone: "late" | "due" | "paid" | "off"; late: boolean } {
  if (i.status === "paid") return { text: i.paid ? `Paid ${short(i.paid)}` : "Paid", tone: "paid", late: false };
  if (i.status === "void") return { text: "Void", tone: "off", late: false };
  if (i.status === "draft") return { text: "Draft", tone: "off", late: false };
  if (i.due) {
    const n = daysBetween(i.due, today);
    return n > 0 ? { text: `${n} day${n === 1 ? "" : "s"} late`, tone: "late", late: true } : { text: n === 0 ? "Due today" : `Due ${short(i.due)}`, tone: "due", late: false };
  }
  const age = i.issued ? daysBetween(i.issued, today) : 0;
  return age > 30 ? { text: `Unpaid for ${age} days`, tone: "late", late: true } : { text: i.issued ? `Sent ${short(i.issued)}` : "Sent", tone: "due", late: false };
}
export const isOpen = (i: HubInvoice) => i.status === "sent";
export const inYear = (i: HubInvoice) => i.status !== "draft" && i.status !== "void";

export function pick(list: HubInvoice[], show: Show, q: string, today: string): HubInvoice[] {
  const want = q.trim().toLowerCase();
  const rows = list.filter((i) => (show === "all" ? true : show === "paid" ? i.status === "paid" : isOpen(i) && (show === "open" || stateOf(i, today).late)))
    .filter((i) => !want || `${i.who} ${i.what} ${i.number}`.toLowerCase().includes(want));
  // Open and late: the most overdue first, then by due day. Everything else: newest first.
  const key = (i: HubInvoice) => i.due ?? i.issued ?? "9999";
  return show === "open" || show === "late" ? rows.sort((a, b) => Number(stateOf(b, today).late) - Number(stateOf(a, today).late) || key(a).localeCompare(key(b)))
    : rows.sort((a, b) => (b.paid ?? b.issued ?? "").localeCompare(a.paid ?? a.issued ?? ""));
}

export type Month = { key: string; name: string; long: string; total: number };
/** Money paid in each of the last n calendar months, this month included. */
export function byMonth(list: HubInvoice[], today: string, n = 12): Month[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: n }, (_, k) => {
    const d = new Date(Date.UTC(y, m - 1 - (n - 1 - k), 15)), key = d.toISOString().slice(0, 7);
    return { key, name: d.toLocaleDateString("en-US", { timeZone: "UTC", month: "short" }), long: d.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" }),
      total: sum(list.filter((i) => i.status === "paid" && i.paid?.startsWith(key)).map((i) => i.total)) };
  });
}
export const shortMoney = (n: number) => (n >= 999500 ? `$${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M` : n >= 1000 ? `$${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : `$${Math.round(n)}`);

const average = (l: HubInvoice[]) => {
  const d = l.filter((i) => i.issued && i.paid).map((i) => Math.max(0, daysBetween(i.issued!, i.paid!)));
  return d.length ? Math.round(d.reduce((a, n) => a + n, 0) / d.length) : null;
};
/** The numbers page, for one direction: the last 12 calendar months, plus everything still unpaid whatever its age. */
export function numbers(list: HubInvoice[], today: string) {
  const months = byMonth(list, today), since = months[0].key + "-01";
  const paid = list.filter((i) => i.status === "paid" && !!i.paid && i.paid >= since), open = list.filter(isOpen);
  const names = [...new Set(paid.map((i) => i.who))];
  const late = (i: HubInvoice) => (i.due ? daysBetween(i.due, today) : 0);
  const bucket = (label: string, f: (i: HubInvoice) => boolean) => { const l = open.filter(f); return { name: label, total: sum(l.map((i) => i.owed)), count: l.length }; };
  return {
    months, since, billed: sum(list.filter((i) => inYear(i) && !!i.issued && i.issued >= since).map((i) => i.total)), paid: sum(paid.map((i) => i.total)),
    owed: sum(open.map((i) => i.owed)), days: average(paid),
    people: names.map((name) => { const l = paid.filter((i) => i.who === name); return { name, total: sum(l.map((i) => i.total)), count: l.length, days: average(l) }; }).sort((a, b) => b.total - a.total),
    ages: [bucket("Not due yet", (i) => !!i.due && late(i) <= 0), bucket("No due date", (i) => !i.due), bucket("1 to 30 days late", (i) => late(i) > 0 && late(i) <= 30), bucket("More than 30 days late", (i) => late(i) > 30)],
  };
}

const cell = (x: unknown) => { const s = x == null ? "" : String(x); return `"${(typeof x === "string" && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
/** Every invoice as a spreadsheet (CSV). Text that a spreadsheet could run as a formula is made plain. */
export function toCsv(list: HubInvoice[], today: string): string {
  const rows = [...list].sort((a, b) => (b.issued ?? "").localeCompare(a.issued ?? "")).map((i) =>
    [i.number, i.dir === "in" ? "Coming in" : "Going out", i.who, i.what, i.issued, i.due, stateOf(i, today).text, i.total, isOpen(i) ? i.owed : 0, i.paid]);
  return [["Number", "Direction", "Who", "For", "Issued", "Due", "Status", "Total", "Still owed", "Paid on"], ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}
