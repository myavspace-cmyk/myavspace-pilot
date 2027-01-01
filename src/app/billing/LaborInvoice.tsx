import Link from "next/link";
import { Chip, fmtDate, money } from "@/app/Shell";

export type LaborInv = { id: string; number: string; event_id: string; total: number; status: string; notes: string | null; due_date: string | null; created_at: string; paid_note: string | null;
  lines: { label: string; qty: number; rate: number; amount: number; hours?: number }[]; events?: { name: string } | null };

// One labor invoice (outside labor company to production company), with its lines folded away.
export default function LaborInvoice({ inv, who, children }: { inv: LaborInv; who: string; children?: React.ReactNode }) {
  return (
    <div className="box flat" data-testid="labor-invoice" data-number={inv.number} style={{ marginBottom: 8 }}>
      <div className="hrow" style={{ border: 0, padding: 0 }}>
        <span><b>{inv.number}</b> · {inv.events?.name ?? "Show"} <span className="small mut">{who} · {fmtDate(inv.created_at.slice(0, 10))}{inv.due_date ? ` · due ${fmtDate(inv.due_date)}` : ""}</span></span>
        <span className="row" style={{ gap: 8 }}><b>{money(inv.total)}</b>
          <Chip s={inv.status === "paid" ? "approved" : inv.status === "void" ? "draft" : "sent"} label={inv.status === "paid" ? "recorded paid" : inv.status === "void" ? "void" : "open"} testid="labor-inv-status" /></span>
      </div>
      <details className="small" style={{ marginTop: 4 }}><summary style={{ cursor: "pointer" }}>{inv.lines.length} line{inv.lines.length === 1 ? "" : "s"}</summary>
        <table className="stack" style={{ marginTop: 6 }}><thead><tr><th>Line</th><th className="num">Hours</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead><tbody>
          {inv.lines.map((l, i) => <tr key={i}><td data-l="Line">{l.label}{l.hours != null && Number(l.qty) !== Number(l.hours) && <div className="mut">{l.hours} worked, {l.qty} billed (minimum)</div>}</td>
            <td data-l="Hours" className="num">{l.hours != null ? l.qty : "—"}</td><td data-l="Rate" className="num">{l.hours != null ? money(l.rate) : "—"}</td><td data-l="Amount" className="num">{money(l.amount)}</td></tr>)}
        </tbody></table>
        {inv.notes && <p style={{ margin: "6px 0 0" }}>Note: {inv.notes}</p>}
        {inv.paid_note && <p className="mut" style={{ margin: "6px 0 0" }}>Payment: {inv.paid_note}</p>}
      </details>
      <div className="small" style={{ marginTop: 4 }}><Link href={`/invoices/print/labor/${inv.id}`} data-testid="invoice-pdf">Download PDF</Link></div>
      {children}
    </div>);
}
