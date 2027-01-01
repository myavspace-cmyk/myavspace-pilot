// Printable invoice (Download PDF): client, labor and crew invoices. The browser's print dialog saves it as a PDF, the
// same way call sheets do. Read-only. Each type keeps its existing access rules: row security on the invoice itself,
// plus the same page checks as where the invoice is shown today (show role and client-finance access for client
// invoices; in-house technicians kept out of company billing). Anything not allowed is a plain 404.
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fmtDate, money } from "@/app/Shell";
import { requireUser } from "@/lib/session";
import { clientFinanceAccess } from "@/lib/finance-access";
import { denyInhouseTech } from "@/lib/office-guard";
import { clientDoc, crewDoc, KINDS, laborDoc, type InvoiceDoc } from "@/lib/invoice-doc";
import PrintButton from "./PrintButton";
import "./invoice-print.css";

type P = { params: Promise<{ kind: string; id: string }> };
const UUID = /^[0-9a-f-]{36}$/i;

// Cached per request: the page title and the page share one lookup.
const load = cache(async (kind: string, id: string): Promise<InvoiceDoc> => {
  if (!(KINDS as readonly string[]).includes(kind) || !UUID.test(id)) notFound();
  const s = await requireUser();
  const sb = s.supabase;
  const names = async (ids: (string | null | undefined)[]) => {
    const want = ids.filter((x): x is string => !!x);
    const { data } = want.length ? await sb.from("orgs").select("id, name").in("id", want) : { data: [] };
    return new Map(((data ?? []) as { id: string; name: string }[]).map((o) => [o.id, o.name]));
  };
  if (kind === "client") {
    const { data: inv } = await sb.from("invoices").select("id, number, kind, lines, subtotal, tax_rate, total, due_date, notes, status, sent_at, created_at, paid_at, paid_note, event_id").eq("id", id).maybeSingle();
    if (!inv) notFound();
    const { data: role } = await sb.rpc("event_role", { p_event: inv.event_id });
    if (role !== "planner" && role !== "production") notFound();
    const { data: ev } = await sb.from("events").select("name, start_date, end_date, planner_org, production_org").eq("id", inv.event_id).maybeSingle();
    if (!ev) notFound();
    const access = await clientFinanceAccess(sb, inv.event_id, role, ev.production_org);
    if (!access.read) notFound();
    const n = await names([ev.production_org, ev.planner_org]);
    const dates = ev.start_date ? fmtDate(ev.start_date) + (ev.end_date && ev.end_date !== ev.start_date ? " – " + fmtDate(ev.end_date) : "") : undefined;
    return clientDoc(inv, { event: inv.event_id, show: ev.name, showDates: dates, from: n.get(ev.production_org) ?? "Production company", to: n.get(ev.planner_org) ?? "Client" });
  }
  if (kind === "labor") {
    await denyInhouseTech(s);
    const { data: inv } = await sb.from("labor_invoices").select("id, number, lines, total, notes, due_date, status, created_at, paid_at, paid_note, labor_org, production_org, events(name)").eq("id", id).maybeSingle();
    if (!inv) notFound();
    const n = await names([inv.labor_org, inv.production_org]);
    return laborDoc(inv, { show: (inv.events as unknown as { name: string } | null)?.name ?? "Show", from: n.get(inv.labor_org) ?? "Labor company", to: n.get(inv.production_org) ?? "Production company",
      sender: s.memberships.some((m) => m.org_id === inv.labor_org) });
  }
  const { data: inv } = await sb.from("crew_invoices").select("id, number, user_id, labor_org, lines, total, notes, status, paid_note, created_at, paid_at, orgs(name)").eq("id", id).maybeSingle();
  if (!inv) notFound();
  const own = inv.user_id === s.user.id;
  if (!own) await denyInhouseTech(s);
  let sender = own ? s.profile?.full_name ?? "Crew member" : "Crew member";
  if (!own) {
    const { data: who } = await sb.rpc("crew_invoice_senders", { p_org: inv.labor_org });
    sender = ((who ?? []) as { user_id: string; full_name: string }[]).find((w) => w.user_id === inv.user_id)?.full_name ?? sender;
  }
  return crewDoc(inv, { from: sender, to: (inv.orgs as unknown as { name: string } | null)?.name ?? "Labor company", own });
});

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { kind, id } = await params;
  const doc = await load(kind, id);
  return { title: doc.fileName, robots: { index: false, follow: false } };
}

export default async function InvoicePrint({ params }: P) {
  const { kind, id } = await params;
  const d = await load(kind, id);
  return (
    <main className="ip-wrap">
      <div className="ip-bar no-print">
        <Link className="btn" href={d.back}>‹ Back</Link>
        <PrintButton />
      </div>
      <article className="ip-doc" data-testid="invoice-doc" data-kind={d.kind} aria-label={`${d.heading} ${d.number}`}>
        {(d.status === "paid" || d.status === "void" || d.status === "draft") && <div className={`ip-stamp ${d.status}`} aria-hidden="true">{d.statusLabel}</div>}
        <header className="ip-head">
          <div><div className="ip-from">{d.from}</div>{d.show && <div className="ip-mut">{d.show}{d.showDates ? ` · ${d.showDates}` : ""}</div>}</div>
          <div className="ip-title"><h1>{d.heading}</h1><div className="ip-num">{d.number}</div><div className="ip-mut">Status: {d.statusLabel}</div></div>
        </header>
        <section className="ip-meta">
          <div><div className="ip-k">Bill to</div><div className="ip-v">{d.to}</div></div>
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
    </main>
  );
}
