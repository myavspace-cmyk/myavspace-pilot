import Link from "next/link";
import { Chip, fmtDate, money } from "@/app/Shell";

export type CrewInv = { id: string; number: string; lines: { label: string; qty: number; rate: number }[]; total: number; notes: string | null; status: string; paid_note: string | null; created_at: string; paid_at: string | null; orgs?: { name: string } | null };

export default function CrewInvoice({ inv, who, children }: { inv: CrewInv; who: string; children?: React.ReactNode }) {
  return (
    <div className="hrow" data-testid="crew-invoice" data-number={inv.number} data-status={inv.status} style={{ display: "block" }}>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <span><b>{inv.number}</b> <span className="small mut">· {who} · sent {fmtDate(inv.created_at.slice(0, 10))}</span></span>
        <span className="row" style={{ gap: 8 }}><b data-testid="crew-invoice-total">{money(inv.total)}</b><Chip s={inv.status === "paid" ? "approved" : inv.status} label={inv.status === "paid" ? "recorded paid" : inv.status === "sent" ? "open" : inv.status} /></span>
      </div>
      <table className="stack small" style={{ marginTop: 6 }}><tbody>{inv.lines.map((l, i) => (
        <tr key={i}><td>{l.label}</td><td className="num">{Number(l.qty)} h × {money(l.rate)}</td><td className="num">{money(Number(l.qty) * Number(l.rate))}</td></tr>
      ))}</tbody></table>
      {inv.notes && <div className="small mut">Note: {inv.notes}</div>}
      {inv.status === "paid" && <div className="small mut">Paid {inv.paid_at ? fmtDate(inv.paid_at.slice(0, 10)) : ""}{inv.paid_note ? ` · ${inv.paid_note}` : ""}</div>}
      <div className="small" style={{ marginTop: 4 }}><Link href={`/invoices/print/crew/${inv.id}`} data-testid="invoice-pdf">Download PDF</Link></div>
      {children}
    </div>
  );
}
