// The shared Invoices view: what's coming in, what's going out, what to do next, one list, and money paid by month.
// Server-rendered; tabs and filters are plain links, so it works without scripts. All figures come from invoice-hub.ts.
import Link from "next/link";
import type { ReactNode } from "react";
import { money } from "@/app/Shell";
import { isOpen, pick, SHOW_LABEL, SHOWS, stateOf, sum, byMonth, type Dir, type HubInvoice, type Show } from "@/lib/invoice-hub";
import type { Problem } from "@/lib/invoice-hub-data";
import { payLaborInvoice, voidLaborInvoice } from "@/app/billing/labor-actions";
import { markCrewPaid, voidInvoice } from "../actions";
import MonthChart from "./MonthChart";
import "./hub.css";

export type Next = { title: string; text: string; button: string; href: string; more?: number };
const PAGE = 100;

export default function InvoiceHub({ base, list, problems, full, dirs, label, today, sp, next, children }: {
  base: "/billing" | "/invoices"; list: HubInvoice[]; problems: Problem[]; full: boolean; dirs: Dir[]; label: string; today: string; sp: Record<string, string | undefined>; next?: Partial<Record<Dir, Next | null>>; children?: ReactNode;
}) {
  const dir: Dir = dirs.includes(sp.tab as Dir) ? (sp.tab as Dir) : dirs[0];
  const show: Show = (SHOWS as readonly string[]).includes(sp.show ?? "") ? (sp.show as Show) : "open";
  const q = (sp.q ?? "").slice(0, 100);
  const url = (o: { tab?: Dir; show?: Show; q?: string }) => {
    const p = new URLSearchParams();
    if (dirs.length > 1) p.set("tab", o.tab ?? dir);
    if ((o.show ?? show) !== "open") p.set("show", o.show ?? show);
    if (o.q ?? q) p.set("q", o.q ?? q);
    return `${base}${p.size ? `?${p}` : ""}`;
  };
  const side = (d: Dir) => list.filter((i) => i.dir === d), failed = (d: Dir) => problems.some((p) => p.dir === d);
  const open = (d: Dir) => { const l = side(d).filter(isOpen); return { total: sum(l.map((i) => i.owed)), count: l.length, late: l.filter((i) => stateOf(i, today).late).length }; };
  const big = (d: Dir) => (failed(d) ? "—" : money(open(d).total));
  const under = (d: Dir) => { if (failed(d)) return "Couldn’t load all of it"; const o = open(d); return o.count ? `${o.count} open${o.late ? `, ${o.late} late` : ""}` : "Nothing open"; };
  const rows = pick(side(dir), show, q, today), n = next?.[dir];
  return (
    <div className="ih" data-testid="invoice-hub" data-tab={dir} data-show={show}>
      <div className="ih-top">
        {dirs.length > 1 ? <nav className="ih-tabs" aria-label="Money coming in or going out">{dirs.map((d) => (
          <Link key={d} href={url({ tab: d, show: "open", q: "" })} className={`ih-tab${d === dir ? " on" : ""}`} aria-current={d === dir ? "page" : undefined} data-testid={`hub-tab-${d}`}><span>{d === "in" ? "Coming in" : "Going out"}</span><b>{big(d)}</b><small>{under(d)}</small></Link>))}</nav>
          : <div className="ih-tab ih-one" data-testid="hub-total"><span>{label}</span><b>{big(dir)}</b><small>{under(dir)}</small></div>}
        {n && <section className="ih-next" data-testid="hub-next"><div><h2>{n.title}</h2><p>{n.text}{n.more ? ` ${n.more} more after this.` : ""}</p></div><Link className="btn pri" href={n.href}>{n.button}</Link></section>}
      </div>
      {children}
      <section id="list" aria-label="Invoices">
        <div className="ih-filters">
          <nav aria-label="Filter invoices">{SHOWS.map((f) => <Link key={f} href={`${url({ show: f })}#list`} className={`btn${f === show ? " on" : ""}`} aria-current={f === show ? "true" : undefined} data-testid={`hub-show-${f}`}>{SHOW_LABEL[f]}</Link>)}</nav>
          <form method="get" action={base} role="search">{dirs.length > 1 && <input type="hidden" name="tab" value={dir} />}<input type="hidden" name="show" value={show} />
            <input name="q" type="search" defaultValue={q} maxLength={100} aria-label="Search invoices" placeholder="Search name, show or number" data-testid="hub-search" /><button className="btn">Search</button></form>
        </div>
        {problems.map((p) => <div key={p.what} className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load {p.what}. Refresh the page to try again.</div>)}
        {rows.length === 0 ? (!failed(dir) && <div className="empty" data-testid="hub-empty">{q ? "No invoices match your search." : show === "late" ? "Nothing is late." : show === "paid" ? "No paid invoices yet." : show === "open" ? "No open invoices." : "No invoices yet."}</div>)
          : <div className="ih-list">{rows.slice(0, PAGE).map((i) => <Row key={`${i.source}${i.id}`} i={i} today={today} />)}</div>}
        {rows.length > PAGE && <p className="small mut">Showing the first {PAGE} of {rows.length}. Search to find the others.</p>}
      </section>
      {!failed(dir) && <MonthChart months={byMonth(side(dir), today)} title={dir === "in" ? "Paid to you by month" : "You paid by month"} more={`${base}/numbers`} />}
      {full && <p className="small mut" data-testid="hub-full">You have a lot of invoices. Totals cover the newest 1,000 of each kind.</p>}
    </div>
  );
}

const ID: Record<HubInvoice["source"], string> = { client: "billing-row", labor: "labor-invoice", crew: "crew-invoice", outside: "outside-row", doc: "client-doc-row" };
function Row({ i, today }: { i: HubInvoice; today: string }) {
  const st = stateOf(i, today);
  const pay = i.act === "pay-crew" || i.act === "pay-labor", empty = !i.lines?.length && !i.notes && !i.paidNote && !i.act?.startsWith("void") && i.act !== "how" && !pay;
  return (
    <article className="ih-row" data-testid={ID[i.source]} data-number={i.number} data-status={i.status}>
      <div className="ih-who"><Link href={i.open}><b>{i.who}</b></Link><span>{i.what}, {i.number}</span></div>
      <span className={`ih-state ${st.tone}`} data-testid="hub-state">{st.text}</span>
      <b className="ih-amt" data-testid={i.source === "crew" ? "crew-invoice-total" : "hub-amount"}>{money(isOpen(i) ? i.owed : i.total)}</b>
      <div className="ih-acts">
        {i.act === "record" && i.href && <Link className="btn sm" href={i.href} data-testid="hub-record">Record payment</Link>}
        {i.status === "draft" ? <Link className="btn sm" href={i.open}>Open draft</Link> : <Link className="btn sm ghost" href={i.pdf} data-testid="invoice-pdf">PDF</Link>}
      </div>
      {!empty && <details className="ih-more"><summary className={pay || i.act === "how" ? "btn sm" : "ih-link"}>{pay ? "Record payment" : i.act === "how" ? "How to pay" : "Details"}</summary>
        <div className="ih-in">
          {i.act === "how" && <p>Pay {i.who} the way you agreed, such as check or bank transfer. They mark it paid here when the money arrives. No money moves through MyAVSpace.</p>}
          {!!i.lines?.length && <table className="stack small"><thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead><tbody>{i.lines.map((l, k) => (
            <tr key={k}><td data-l="Item">{l.label}</td><td data-l="Qty" className="num">{l.qty}</td><td data-l="Rate" className="num">{money(l.rate)}</td><td data-l="Amount" className="num">{money(l.amount)}</td></tr>))}</tbody></table>}
          {i.notes && <p>Note: {i.notes}</p>}
          {i.paidNote && <p>Payment: {i.paidNote}</p>}
          {pay && <form action={i.act === "pay-crew" ? markCrewPaid : payLaborInvoice} className="inl"><input type="hidden" name="invoice" value={i.id} />
            <label className="f">Payment note (optional)<input name="note" maxLength={200} placeholder="e.g. ACH 12/03" data-testid="paid-note" /></label><button className="btn pri" data-testid={i.act === "pay-crew" ? "mark-crew-paid" : "pay-labor-invoice"}>Mark as paid</button></form>}
          {i.act === "void-crew" && <form action={voidInvoice}><input type="hidden" name="invoice" value={i.id} /><button className="btn sm" data-testid="void-invoice">Void this invoice</button></form>}
          {i.act === "void-labor" && <form action={voidLaborInvoice}><input type="hidden" name="invoice" value={i.id} /><button className="btn sm" data-testid="void-labor-invoice">Void this invoice</button></form>}
        </div></details>}
    </article>);
}
