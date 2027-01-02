// The quote or invoice as a paper document, in the company's own color. Read-only; no data loading here.
import type { CSSProperties } from "react";
import { fmtDate, money } from "@/app/Shell";
import { DEFAULT_FEE_LABEL, docTotals, inkOn, printRows, safeColor, type ClientDoc } from "@/lib/client-doc";

export default function ClientDocument({ d }: { d: ClientDoc }) {
  const c = d.company ?? {}, h = d.head ?? {}, inv = d.kind === "invoice", color = safeColor(c.color), t = docTotals(d);
  const names = inv && d.show_names && d.days.some((x) => x.rows.some((r) => r.tech));
  const ot = d.days.some((x) => x.rows.some((r) => Number(r.ot) > 0));
  const long = (x: string) => new Date(x + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
  const pay = inv ? c.final_pay : c.deposit_pay;
  return (
    <article className={`cd-doc ${d.kind}`} style={{ "--cd": color, "--cd-ink": inkOn(color) } as CSSProperties} data-testid="client-doc" aria-label={`${d.kind} ${d.number}`}>
      {(d.status === "draft" || d.status === "void" || d.status === "paid") && <div className="cd-stamp">{d.status === "paid" ? "Paid" : d.status === "void" ? "Void" : "Draft"}</div>}
      <header className="cd-head"><h1>{c.name}</h1><p className="cd-tag">{c.tagline ? `${c.tagline} | ` : ""}{inv ? "Invoice" : "Quote"}</p></header>
      {c.contact && <p className="cd-contact">{c.contact}</p>}
      <p className="cd-terms">{inv ? "Invoice" : "Quote"} {d.number}{d.rev > 1 ? ` rev ${d.rev}` : ""}{inv ? ` | Due date: ${d.due_date ? long(d.due_date) : "On receipt"}` : ""}</p>
      <section className="cd-meta">
        <div><h2>{inv ? "Bill to" : "Prepared for"}</h2><b>{d.client_name}</b>{h.contact && <span>Attn: {h.contact}</span>}{inv && <span>Invoice date: {fmtDate(d.issued)}</span>}</div>
        <div><h2>{inv ? "Event / venue" : "Event"}</h2><b>{h.event || "—"}</b>{h.venue && <span>{h.venue}</span>}{h.dates && <span>{h.dates}</span>}</div>
        <div><h2>{inv ? "Project / labor order" : "Issued"}</h2>{inv ? <b>{h.job ? `Job #: ${h.job}` : "—"}</b> : <><b>{long(d.issued)}</b><span>Estimated labor quote</span>{h.job && <span>Job #: {h.job}</span>}</>}
          {h.coordinator && <span>Coordinator: {h.coordinator}</span>}{inv && h.labor_order && <span>Labor order: {h.labor_order}</span>}</div>
      </section>
      {h.onsite && <p className="cd-contact">On-site contact: {h.onsite}</p>}
      {d.days.map((x, i) => (
        <section className="cd-day" key={i}>
          {x.title && <h3>{x.title}</h3>}
          <table><thead><tr><th>Area</th><th>Position</th>{names && <th>Technician</th>}<th>Call time</th><th className="c">Qty</th><th className="c">Hrs</th>{ot && <th className="c">OT</th>}<th className="n">Rate/per</th><th className="n">Total</th></tr></thead>
            <tbody>{printRows(x.rows, names).map((r, j) => (
              <tr key={j} data-testid="client-doc-line"><td>{r.area}</td><td>{r.position}</td>{names && <td>{r.tech || "—"}</td>}<td>{r.call && r.call.toUpperCase() !== "TBD" ? r.call : inv ? "—" : <mark>TBD</mark>}</td>
                <td className="c">{Number(r.qty)}</td><td className="c">{Number(r.hrs) || "—"}</td>{ot && <td className="c">{Number(r.ot) || "—"}</td>}<td className="n">{money(r.rate)}</td><td className="n">{money(r.amount)}</td></tr>))}</tbody></table>
          <p className="cd-sub"><span>Subtotal</span><b>{money(x.subtotal)}</b></p>
        </section>))}
      <table className="cd-totals"><tbody>
        <tr><td>Labor subtotal</td><td className="n">{money(d.subtotal)}</td></tr>
        {Number(d.fee) > 0 && <tr><td>{c.fee_label || DEFAULT_FEE_LABEL} ({Number(d.fee_pct)}%)</td><td className="n">{money(d.fee)}</td></tr>}
        {inv ? <>
          {Number(d.deposit_received) > 0 && <><tr className="l"><td>Total amount</td><td className="n">{money(d.total)}</td></tr><tr><td>Deposit received</td><td className="n">–{money(d.deposit_received)}</td></tr></>}
          <tr className="g"><td>Total invoice due</td><td className="n" data-testid="client-doc-due">{money(d.status === "paid" || d.status === "void" ? 0 : t.due)}</td></tr>
        </> : <>
          <tr className="g"><td>Total estimated quote</td><td className="n" data-testid="client-doc-due">{money(d.total)}</td></tr>
          {t.deposit > 0 && <><tr className="l"><td>{Number(d.deposit_pct)}% deposit to book</td><td className="n">{money(t.deposit)}</td></tr><tr><td>Estimated balance</td><td className="n">{money(t.afterDeposit)}</td></tr></>}
        </>}
      </tbody></table>
      {d.notes && <section className="cd-box"><h3>Notes</h3><p>{d.notes}</p></section>}
      {c.scope_notes && <section className="cd-box"><h3>Billing &amp; scope notes</h3><p>{c.scope_notes}</p></section>}
      {pay && d.status !== "void" && d.status !== "paid" && <section className="cd-box"><h3>{inv ? "Payment" : "Deposit payment"}</h3><p>{pay}</p></section>}
      {c.footer && <footer className="cd-foot">{c.footer}</footer>}
    </article>
  );
}
