// Client quotes and invoices: a labor or production company's own documents for its clients, on MyAVSpace or not.
import Link from "next/link";
import Shell, { Chip, fmtDate, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { companyStaff } from "@/lib/company-scope";
import { requireUser } from "@/lib/session";
import { denyInhouseTech } from "@/lib/office-guard";
import { canUse, STATUS } from "@/lib/client-doc";
import { todayIn } from "@/lib/invoice-glance";
import "./quotes.css";

type Row = { id: string; kind: string; number: string; rev: number; status: string; client_name: string; event: string | null; issued: string; due_date: string | null; total: number; balance: number };

export default async function ClientDocs({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  await denyInhouseTech(s);
  const orgs = s.memberships.filter((m) => m.role === "admin" && canUse(m.orgs?.kind));
  const org = orgs.find((m) => m.org_id === sp.org) ?? orgs[0];
  const { data, error } = org ? await s.supabase.rpc("client_docs_list", { p_org: org.org_id }) : { data: [], error: null };
  const rows = (data ?? []) as Row[];
  const today = todayIn();
  const table = (kind: string, title: string, empty: string) => {
    const list = rows.filter((r) => r.kind === kind);
    return (
      <section className="box sec" id={`${kind}s`} data-testid={`client-${kind}s`}>
        <div className="bh"><h2>{title}</h2><Link className="btn pri sm" href={`/billing/quotes/new?kind=${kind}&org=${org!.org_id}`} data-testid={`new-${kind}`}>+ New {kind}</Link></div>
        {error ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load these. Refresh the page to try again.</div> : list.length === 0 ? <div className="empty">{empty}</div> : (
          <table className="stack"><thead><tr><th>Number</th><th>Client</th><th>Event</th><th>{kind === "invoice" ? "Due" : "Issued"}</th><th className="num">{kind === "invoice" ? "Amount due" : "Total"}</th><th>Status</th></tr></thead>
            <tbody>{list.map((r) => {
              const late = kind === "invoice" && r.status === "sent" && !!r.due_date && r.due_date < today;
              const day = kind === "invoice" ? r.due_date : r.issued;
              return (
                <tr key={r.id} data-testid="client-doc-row">
                  <td data-l="Number"><Link href={r.status === "draft" ? `/billing/quotes/${r.id}` : `/billing/quotes/print/${r.id}`}><b>{r.number}</b></Link>{r.rev > 1 && <span className="small mut"> rev {r.rev}</span>}</td>
                  <td data-l="Client">{r.client_name}</td><td data-l="Event">{r.event || "—"}</td><td data-l={kind === "invoice" ? "Due" : "Issued"}>{day ? fmtDate(day) : "—"}</td>
                  <td data-l={kind === "invoice" ? "Amount due" : "Total"} className="num">{money(kind === "invoice" ? (r.status === "paid" ? 0 : r.balance) : r.total)}</td>
                  <td data-l="Status"><Chip s={r.status === "paid" || r.status === "accepted" ? "approved" : r.status === "void" || late ? "declined" : r.status} label={late ? "overdue" : STATUS[r.status] ?? r.status} /></td>
                </tr>);
            })}</tbody></table>)}
      </section>);
  };
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/billing" title="Client quotes & invoices">
      <div className="head"><div><Link href="/billing" className="small mut">← Invoices</Link><h1 style={{ marginTop: 6 }}>Client quotes &amp; invoices</h1>
        <p className="sub">Build a quote by day and position, turn it into an invoice, and download either as a PDF.</p></div>
        {org && <Link className="btn" href={`/billing/quotes/settings?org=${org.org_id}`} data-testid="doc-settings">PDF settings</Link>}</div>
      <Flash msg={sp.msg} err={sp.err} />
      {orgs.length > 1 && <nav className="row cq-orgs" aria-label="Company">{orgs.map((m) => <Link key={m.org_id} className={`btn sm${m.org_id === org!.org_id ? " pri" : ""}`} href={`/billing/quotes?org=${m.org_id}`}>{m.orgs.name}</Link>)}</nav>}
      {!org ? <div className="empty" data-testid="client-docs-denied">This is for admins of labor and production companies.</div> : <>
        {table("quote", "Quotes", "No quotes yet. Start one and add the crew you need for each day.")}
        {table("invoice", "Invoices", "No invoices yet. Open a quote and choose Make invoice, or start a new one.")}
      </>}
    </Shell>
  );
}
