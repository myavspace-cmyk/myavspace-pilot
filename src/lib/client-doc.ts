// Client quotes and invoices (/billing/quotes). Pure types and shaping, unit-tested (tests/unit/client-docs.test.mjs).
// The database (client_doc_* functions) decides access and works out every stored total; previews here use the same rule.
export type DocKind = "quote" | "invoice";
export type DocRow = { area: string; position: string; tech: string; call: string; qty: number; hrs: number; ot: number; rate: number; amount: number };
export type DocDay = { title: string; rows: DocRow[]; subtotal: number };
export type DocHead = { contact?: string; event?: string; venue?: string; dates?: string; onsite?: string; job?: string; coordinator?: string; labor_order?: string };
export type DocCompany = { name?: string; color?: string; tagline?: string; contact?: string; fee_label?: string; fee_pct?: number; deposit_pct?: number; terms_days?: number;
  scope_notes?: string; deposit_pay?: string; final_pay?: string; footer?: string };
export type ClientDoc = { id: string; org_id: string; kind: DocKind; number: string; rev: number; status: string; client_name: string; head: DocHead; days: DocDay[];
  show_names: boolean; issued: string; due_date: string | null; fee_pct: number; deposit_pct: number; deposit_received: number; subtotal: number; fee: number; total: number;
  notes: string | null; company: DocCompany };

export const DEFAULT_COLOR = "#8004c4";
export const DEFAULT_FEE_LABEL = "Labor management & coordination";
const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (s: unknown) => (Number.isFinite(Number(s)) ? Number(s) : 0);

/** People x (rate + overtime hours x 1.5 x hourly rate). */
export function rowAmount(r: { qty: unknown; hrs: unknown; ot: unknown; rate: unknown }): number {
  const q = String(r.qty ?? "").trim() === "" ? 1 : num(r.qty), h = num(r.hrs), o = num(r.ot), rate = num(r.rate);
  return cents(q * (rate + (o > 0 && h > 0 ? (o * 1.5 * rate) / h : 0)));
}

/** Rows as printed: names off combines identical calls into one line with the head count, like the quote. */
export function printRows(rows: DocRow[], names: boolean): DocRow[] {
  if (names) return rows;
  const out: DocRow[] = [];
  for (const r of rows) {
    const same = out.find((x) => x.area === r.area && x.position === r.position && x.call === r.call && x.hrs === r.hrs && x.ot === r.ot && x.rate === r.rate);
    if (same) { same.qty = Number(same.qty) + Number(r.qty); same.amount = cents(Number(same.amount) + Number(r.amount)); }
    else out.push({ ...r, tech: "" });
  }
  return out;
}

export function docTotals(d: Pick<ClientDoc, "total" | "deposit_pct" | "deposit_received">) {
  const total = Number(d.total), deposit = cents((total * Number(d.deposit_pct)) / 100);
  return { deposit, afterDeposit: cents(total - deposit), due: cents(total - Number(d.deposit_received)) };
}

/** Black or white text, whichever reads better on the company color. */
export function inkOn(color: string): "#000000" | "#ffffff" {
  const c = [1, 3, 5].map((i) => { const v = parseInt(color.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] > 0.179 ? "#000000" : "#ffffff";
}
export const safeColor = (c?: string | null) => (/^#[0-9a-f]{6}$/i.test(c ?? "") ? (c as string) : DEFAULT_COLOR);
export const STATUS: Record<string, string> = { draft: "draft", sent: "open", accepted: "accepted", paid: "recorded paid", void: "void" };
export const canUse = (kind?: string) => kind === "labor" || kind === "production";
