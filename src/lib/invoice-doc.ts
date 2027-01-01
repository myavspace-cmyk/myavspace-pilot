// Printable invoice documents (Download PDF). Pure shaping, unit-tested (tests/unit/invoice-pdf.test.mjs). The page that
// loads the rows keeps each invoice type's existing access rules; this only turns a row into what the document shows.

export type DocLine = { label: string; qty: number; rate: number; amount: number; note?: string };
export type InvoiceDoc = {
  kind: "client" | "labor" | "crew" | "outside"; number: string; heading: string; status: string; statusLabel: string;
  from: string; to: string; toAddress?: string; show?: string; showDates?: string; issued: string | null; due: string | null;
  lines: DocLine[]; subtotal: number; taxRate: number; tax: number; total: number;
  notes: string | null; paid: string | null; back: string; fileName: string;
};
type RawLine = { label?: string; qty?: number | string; rate?: number | string; amount?: number | string; hours?: number | string | null };

export const KINDS = ["client", "labor", "crew", "outside"] as const;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const cents = (n: number) => Math.round(n * 100) / 100;
const day = (ts: string | null | undefined) => (ts ? ts.slice(0, 10) : null);

export const STATUS_LABEL: Record<string, string> = { draft: "Draft", sent: "Open", paid: "Paid", void: "Void" };
const KIND_HEADING: Record<string, string> = { deposit: "Deposit invoice", progress: "Progress invoice", final: "Invoice" };

export function docLines(raw: unknown): DocLine[] {
  return (Array.isArray(raw) ? raw : []).map((l: RawLine) => {
    const qty = num(l.qty), rate = num(l.rate);
    const amount = l.amount != null ? num(l.amount) : cents(qty * rate);
    const hours = l.hours != null ? num(l.hours) : null;
    return { label: String(l.label ?? ""), qty, rate, amount: cents(amount), note: hours != null && hours !== qty ? `${hours} worked, ${qty} billed (minimum)` : undefined };
  });
}

/** Safe file name from the invoice number (browsers use the page title when saving as PDF). */
export const fileName = (number: string) => "Invoice " + number.replace(/[^A-Za-z0-9 _.-]/g, "").slice(0, 40);

export function clientDoc(i: { number: string; kind: string; lines: unknown; subtotal: number | string; tax_rate: number | string; total: number | string;
  due_date: string | null; notes: string | null; status: string; sent_at: string | null; created_at: string | null; paid_at: string | null; paid_note: string | null },
  ctx: { event: string; show: string; showDates?: string; from: string; to: string }): InvoiceDoc {
  const total = num(i.total), subtotal = num(i.subtotal);
  return { kind: "client", number: i.number, heading: KIND_HEADING[i.kind] ?? "Invoice", status: i.status, statusLabel: STATUS_LABEL[i.status] ?? i.status,
    from: ctx.from, to: ctx.to, show: ctx.show, showDates: ctx.showDates, issued: day(i.sent_at ?? i.created_at), due: i.due_date,
    lines: docLines(i.lines), subtotal, taxRate: num(i.tax_rate), tax: cents(total - subtotal), total, notes: i.notes,
    paid: i.status === "paid" ? [day(i.paid_at), i.paid_note].filter(Boolean).join(" · ") || "Recorded paid" : null,
    back: `/events/${ctx.event}/money`, fileName: fileName(i.number) };
}

export function laborDoc(i: { number: string; lines: unknown; total: number | string; notes: string | null; due_date: string | null; status: string;
  created_at: string | null; paid_at?: string | null; paid_note: string | null }, ctx: { show: string; from: string; to: string; sender?: boolean }): InvoiceDoc {
  const lines = docLines(i.lines), total = num(i.total);
  return { kind: "labor", number: i.number, heading: "Labor invoice", status: i.status, statusLabel: STATUS_LABEL[i.status] ?? i.status,
    from: ctx.from, to: ctx.to, show: ctx.show, issued: day(i.created_at), due: i.due_date, lines, subtotal: total, taxRate: 0, tax: 0, total,
    notes: i.notes, paid: i.status === "paid" ? [day(i.paid_at), i.paid_note].filter(Boolean).join(" · ") || "Recorded paid" : null,
    back: ctx.sender === false ? "/billing#labor-to-pay" : "/billing#labor-sent", fileName: fileName(i.number) };
}

export function crewDoc(i: { number: string; lines: unknown; total: number | string; notes: string | null; status: string; created_at: string | null;
  paid_at: string | null; paid_note: string | null }, ctx: { from: string; to: string; own: boolean }): InvoiceDoc {
  const total = num(i.total);
  return { kind: "crew", number: i.number, heading: "Crew invoice", status: i.status, statusLabel: STATUS_LABEL[i.status] ?? i.status,
    from: ctx.from, to: ctx.to, issued: day(i.created_at), due: null, lines: docLines(i.lines), subtotal: total, taxRate: 0, tax: 0, total,
    notes: i.notes, paid: i.status === "paid" ? [day(i.paid_at), i.paid_note].filter(Boolean).join(" · ") || "Recorded paid" : null,
    back: ctx.own ? "/invoices#sent" : "/billing#crew-invoices", fileName: fileName(i.number) };
}

/** A freelancer's invoice to a company outside MyAVSpace (public.outside_invoices). */
export function outsideDoc(i: { number: string; lines: unknown; subtotal: number | string; tax_rate: number | string; total: number | string;
  due_date: string | null; notes: string | null; status: string; sent_at: string | null; created_at: string | null; paid_at: string | null; paid_note: string | null;
  client_name: string; client_address?: string | null }, ctx: { from: string }): InvoiceDoc {
  const total = num(i.total), subtotal = num(i.subtotal);
  return { kind: "outside", number: i.number, heading: "Invoice", status: i.status, statusLabel: STATUS_LABEL[i.status] ?? i.status,
    from: ctx.from, to: i.client_name, toAddress: i.client_address ?? undefined, issued: day(i.sent_at ?? i.created_at), due: i.due_date,
    lines: docLines(i.lines), subtotal, taxRate: num(i.tax_rate), tax: cents(total - subtotal), total, notes: i.notes,
    paid: i.status === "paid" ? [day(i.paid_at), i.paid_note].filter(Boolean).join(" · ") || "Recorded paid" : null,
    back: "/invoices#outside", fileName: fileName(i.number) };
}

/** What public.invoice_share_view returns for a private invoice link (no payment notes in it). */
export type SharedInvoice = {
  kind: string; invoice_kind?: string | null; number: string; status: string; lines: unknown; subtotal: number | string; tax_rate: number | string;
  total: number | string; due_date: string | null; notes: string | null; issued: string | null; paid_at: string | null;
  show?: string | null; from: string; to: string; to_address?: string | null; expires_at: string;
};

/** The same document, for someone the invoice was emailed to. No way back into the app from it. */
export function sharedDoc(x: SharedInvoice, showDates?: string): InvoiceDoc {
  const base = { number: String(x.number ?? ""), lines: x.lines, total: x.total, notes: x.notes ?? null, status: String(x.status ?? ""),
    created_at: x.issued ?? null, paid_at: x.paid_at ?? null, paid_note: null };
  const d = x.kind === "client"
    ? clientDoc({ ...base, kind: String(x.invoice_kind ?? ""), subtotal: x.subtotal, tax_rate: x.tax_rate, due_date: x.due_date ?? null, sent_at: x.issued ?? null },
        { event: "", show: x.show ?? "Show", showDates, from: x.from, to: x.to })
    : x.kind === "outside"
      ? outsideDoc({ ...base, subtotal: x.subtotal, tax_rate: x.tax_rate, due_date: x.due_date ?? null, sent_at: x.issued ?? null, client_name: x.to, client_address: x.to_address }, { from: x.from })
    : x.kind === "labor"
      ? laborDoc({ ...base, due_date: x.due_date ?? null }, { show: x.show ?? "Show", from: x.from, to: x.to })
      : crewDoc(base, { from: x.from, to: x.to, own: false });
  return { ...d, back: "" };
}
