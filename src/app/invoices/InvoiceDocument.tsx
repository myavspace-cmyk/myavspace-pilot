// The invoice itself, as a paper-style document. Shared by the printable page (signed in) and the private link page
// (/invoice-link/<token>, for people the invoice was emailed to). Read-only; no data loading here.
import { fmtDate, money } from "@/app/Shell";
import type { InvoiceDoc } from "@/lib/invoice-doc";
import "./print/[kind]/[id]/invoice-print.css";

export default function InvoiceDocument({ d }: { d: InvoiceDoc }) {
  return (
    <article className="ip-doc" data-testid="invoice-doc" data-kind={d.kind} aria-label={`${d.heading} ${d.number}`}>
      {(d.status === "paid" || d.status === "void" || d.status === "draft") && <div className={`ip-stamp ${d.status}`} aria-hidden="true">{d.statusLabel}</div>}
      <header className="ip-head">
        <div><div className="ip-from">{d.from}</div>{d.show && <div className="ip-mut">{d.show}{d.showDates ? ` · ${d.showDates}` : ""}</div>}</div>
        <div className="ip-title"><h1>{d.heading}</h1><div className="ip-num">{d.number}</div><div className="ip-mut">Status: {d.statusLabel}</div></div>
      </header>
      <section className="ip-meta">
        <div><div className="ip-k">Bill to</div><div className="ip-v">{d.to}</div>{d.toAddress && <div className="ip-mut ip-addr">{d.toAddress}</div>}</div>
        <div><div className="ip-k">Issued</div><div className="ip-v">{d.issued ? fmtDate(d.issued) : "—"}</div></div>
        <div><div className="ip-k">Due</div><div className="ip-v">{d.due ? fmtDate(d.due) : "On receipt"}</div></div>
        <div><div className="ip-k">Amount due</div><div className="ip-v"><b>{d.status === "sent" ? money(d.total) : money(0)}</b></div></div>
      </section>
      <table className="ip-lines">
        <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
        <tbody>{d.lines.map((l, i) => (
          <tr key={i} data-testid="invoice-doc-line"><td>{l.label}{l.note && <div className="ip-mut">{l.note}</div>}</td>
            <td className="num">{l.qty}</td><td className="num">{money(l.rate)}</td><td className="num">{money(l.amount)}</td></tr>
        ))}</tbody>
      </table>
      <div className="ip-totals">
        {d.taxRate > 0 && <><span>Subtotal</span><span className="num">{money(d.subtotal)}</span><span>Tax ({d.taxRate}%)</span><span className="num">{money(d.tax)}</span></>}
        <span className="ip-total-k">Total</span><span className="num ip-total-v" data-testid="invoice-doc-total">{money(d.total)}</span>
      </div>
      {d.notes && <section className="ip-notes"><div className="ip-k">Notes</div><p>{d.notes}</p></section>}
      {d.paid && <section className="ip-notes"><div className="ip-k">Payment</div><p>{d.paid}</p></section>}
      <footer className="ip-foot">Created with MyAVSpace. Payments aren&apos;t processed in MyAVSpace during the pilot; pay as agreed with {d.from}.</footer>
    </article>
  );
}
