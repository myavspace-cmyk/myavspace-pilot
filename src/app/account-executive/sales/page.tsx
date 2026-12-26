import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { STAGES, money, uuid, lineText, type Line } from "@/lib/sales";
import { salesAction } from "../sales-actions";

type Account = { org_id: string; name: string };
type Deal = { id: string; org_id: string; name: string; stage: keyof typeof STAGES; amount: number; close_date: string | null;
  follow_up: string | null; notes: string; commission?: number | null };
type Quote = { id: string; title: string; items: Line[]; total: number; valid_until: string; status: string };
type Mail = { id: string; recipient: string; subject: string; body: string; quote_id: string | null; status: string; delivery: string | null };
type Contact = { id: string; email: string };
type Directory = { available: { id: string; name: string }[]; accounts: Account[]; deals: Deal[]; permissions: string[] };
type Detail = { account: Account; deals: Deal[]; quotes: Quote[]; outreach: Mail[]; activity: { action: string; at: string }[] };

function Hidden({ op, org, id }: { op: string; org?: string; id?: string }) {
  return <><input type="hidden" name="op" value={op} />{org && <input type="hidden" name="org" value={org} />}
    {id && <input type="hidden" name="id" value={id} />}</>;
}
function DealForm({ org, deal }: { org: string; deal?: Deal }) {
  return <form action={salesAction} className="form">
    <Hidden op="deal" org={org} id={deal?.id} />
    <label className="f">Opportunity name<input name="name" required maxLength={160} defaultValue={deal?.name ?? ""} /></label>
    <label className="f">Stage<select name="stage" defaultValue={deal?.stage ?? "prospect"}>
      {Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
    <label className="f">Expected or booked value ($)<input name="amount" type="number" min="0" max="100000000000" step="0.01" required defaultValue={deal?.amount ?? 0} /></label>
    <label className="f">Expected close<input name="close" type="date" defaultValue={deal?.close_date ?? ""} /></label>
    <label className="f">Next follow-up<input name="follow" type="date" defaultValue={deal?.follow_up ?? ""} /></label>
    <label className="f full">Opportunity notes<textarea name="notes" maxLength={4000} defaultValue={deal?.notes ?? ""} /></label>
    <p className="small mut full">Closing won records the booked value and the current commission rate. Closed won opportunities cannot be edited here.</p>
    <div className="row full"><button className="btn pri">Save opportunity</button></div>
  </form>;
}
function QuoteForm({ org, quote }: { org: string; quote?: Quote }) {
  return <form action={salesAction} className="form"><Hidden op="quote" org={org} id={quote?.id} />
    <label className="f full">Quote title<input name="title" required maxLength={160} defaultValue={quote?.title ?? ""} /></label>
    <label className="f">Valid through<input name="until" type="date" required defaultValue={quote?.valid_until ?? ""} /></label>
    <label className="f full">Line items, one per line: description | quantity | unit price
      <textarea name="lines" rows={5} required defaultValue={quote ? lineText(quote.items) : ""} placeholder="Platform onboarding | 1 | 500.00" /></label>
    <div className="row full"><button className="btn pri">Save draft quote</button></div>
  </form>;
}
function MailForm({ org, contacts, quotes, mail }: { org: string; contacts: Contact[]; quotes: Quote[]; mail?: Mail }) {
  return <form action={salesAction} className="form"><Hidden op="draft" org={org} id={mail?.id} />
    <label className="f full">Recipient<select name="recipient" required defaultValue={mail?.recipient ?? ""}>
      <option value="">Choose opted-in company admin</option>{contacts.map(c => <option key={c.id} value={c.id}>{c.email}</option>)}</select></label>
    <label className="f full">Subject<input name="subject" required maxLength={160} defaultValue={mail?.subject ?? ""} /></label>
    <label className="f full">Message<textarea name="body" rows={5} required maxLength={4000} defaultValue={mail?.body ?? ""} /></label>
    <label className="f full">Attach quote (optional)<select name="quote" defaultValue={mail?.quote_id ?? ""}>
      <option value="">No quote</option>{quotes.filter(q => ["draft","open"].includes(q.status)).map(q =>
        <option key={q.id} value={q.id}>{q.title} · {money(q.total)}</option>)}</select></label>
    <div className="row full"><button className="btn pri" disabled={!contacts.length}>Save email draft</button></div>
  </form>;
}

export default async function Sales({ searchParams }: { searchParams: Promise<Record<string,string | undefined>> }) {
  if (!featureOn("account_executives")) notFound();
  const s = await requireUser(); const sp = await searchParams;
  const { data, error } = await s.supabase.rpc("sales_directory");
  const dir = data as Directory | null;
  const shell = (children: React.ReactNode) => <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships}
    isFreelancer={s.isFreelancer} active="/account-executive" title="Sales workspace">
    <div className="head"><div><h1>Sales workspace</h1><p className="sub">Production companies, opportunities and quotes.</p></div>
      <a className="btn" href="/account-executive">Assigned accounts</a></div><Flash msg={sp.msg} err={sp.err} />{children}
  </Shell>;
  if (error || !dir) return shell(<div className="empty">Sales workspace is unavailable. Ask a Super Admin to check your permissions and the sales migration.</div>);
  const org = sp.org && uuid(sp.org) && dir.accounts.some(a => a.org_id === sp.org) ? sp.org : null;
  const can = (p: string) => dir.permissions.includes(p);
  const [detailRes, contactsRes] = org ? await Promise.all([
    s.supabase.rpc("sales_detail", { p_org: org }),
    can("outreach") || can("quotes") ? s.supabase.rpc("sales_contacts", { p_org: org }) : Promise.resolve({ data: [] }),
  ]) : [{ data: null }, { data: [] }];
  const detail = detailRes.data as Detail | null;
  const contacts = (contactsRes.data ?? []) as Contact[];
  return shell(<>
    <section className="box sec"><h2>Pipeline overview</h2>
      <div className="rpt-tiles rev-tiles">{Object.entries(STAGES).map(([k, label]) => {
        const ds = dir.deals.filter(d => d.stage === k);
        return <div className="rpt-tile" key={k}><span className="small mut">{label}</span><b>{ds.length}</b>
          <span className="small">{money(ds.reduce((n,d) => n + Number(d.amount), 0))}</span></div>;
      })}</div>
    </section>
    {can("commissions") && <section className="box sec"><h2>My commissions</h2><p>Recorded on closed-won opportunities</p><b>{money(dir.deals.reduce((n,d) => n + Number(d.commission ?? 0), 0))}</b></section>}
    <section className="box sec"><h2>My production companies</h2>
      {dir.accounts.length ? <div className="sc-list">{dir.accounts.map(a => <a key={a.org_id} className="btn"
        href={"/account-executive/sales?org=" + a.org_id}>{a.name} · {dir.deals.filter(d => d.org_id === a.org_id).length} opportunities</a>)}</div>
        : <p className="mut">You have not selected a production company yet.</p>}
      {can("pipeline") && <form action={salesAction} className="form sec"><Hidden op="claim" />
        <label className="f">Available production companies<select name="org" required defaultValue=""><option value="">Choose company</option>
          {dir.available.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <div className="row full"><button className="btn pri" disabled={!dir.available.length}>Manage company</button></div>
      </form>}
    </section>
    {org && !detail && <div className="empty">This company could not be loaded.</div>}
    {org && detail && <>
      <section className="box sec"><h2>{detail.account.name} · Opportunities</h2>
        {detail.deals.map(d => <details className="acct" key={d.id}><summary className="acct-sum"><b>{d.name}</b>
          <span>{STAGES[d.stage]} · {money(d.amount)}{d.follow_up ? " · Follow-up " + d.follow_up : ""}</span></summary>
          <div className="acct-body">{can("commissions") && d.commission != null && <p>Commission earned on booked value · {money(d.commission)}</p>}
            {d.stage !== "won" && can("pipeline") ? <DealForm org={org} deal={d} /> : <p>{d.notes}</p>}</div></details>)}
        {!detail.deals.length && <p className="mut">No opportunities yet.</p>}
        {can("pipeline") && <details className="acct sec"><summary className="acct-sum">New opportunity</summary>
          <div className="acct-body"><DealForm org={org} /></div></details>}
      </section>
      {can("quotes") && <section className="box sec"><h2>Sales quotes</h2>
        {detail.quotes.map(q => <details className="acct" key={q.id}><summary className="acct-sum"><b>{q.title}</b>
          <span>{money(q.total)} · {q.status} · Valid through {q.valid_until}</span></summary><div className="acct-body">
          {q.status === "draft" ? <><QuoteForm org={org} quote={q} /><form action={salesAction} className="sec">
            <Hidden op="publish" org={org} id={q.id} /><button className="btn">Publish to company</button></form></>
            : <ul>{q.items.map((l,i) => <li key={i}>{l.description} · {l.quantity} × {money(l.unit_price)}</li>)}</ul>}
          {["draft","open"].includes(q.status) && <form action={salesAction} className="sec"><Hidden op="void" org={org} id={q.id} /><button className="btn">Void quote</button></form>}
          </div></details>)}
        <details className="acct sec"><summary className="acct-sum">New quote</summary><div className="acct-body"><QuoteForm org={org} /></div></details>
      </section>}
      {can("outreach") && <section className="box sec"><h2>Email outreach</h2>
        <p className="small mut">Only opted-in, approved company admins can receive outreach. Delivery uses the existing email service.</p>
        {!contacts.length && <p>No eligible opted-in recipients are available.</p>}
        {detail.outreach.map(m => <details className="acct" key={m.id}><summary className="acct-sum"><b>{m.subject}</b>
          <span>{m.status === "draft" ? "Draft" : m.delivery ?? "Queued"}</span></summary><div className="acct-body">
          {m.status === "draft" ? <><MailForm org={org} contacts={contacts} quotes={detail.quotes} mail={m} />
            <form action={salesAction} className="sec"><Hidden op="send" org={org} id={m.id} /><button className="btn pri">Send this draft</button></form></>
            : <p style={{ whiteSpace: "pre-wrap" }}>{m.body}</p>}</div></details>)}
        <details className="acct sec"><summary className="acct-sum">Compose email</summary><div className="acct-body">
          <MailForm org={org} contacts={contacts} quotes={detail.quotes} /></div></details>
      </section>}
      <section className="box sec"><h2>Activity</h2>{detail.activity.map((v,i) => <p key={i} className="small">{v.action} · {new Date(v.at).toLocaleString("en-US", { timeZone: "America/New_York" })} ET</p>)}
        {!detail.activity.length && <p className="mut">No activity yet.</p>}</section>
    </>}
  </>);
}
