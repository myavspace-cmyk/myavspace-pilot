import Shell, { fmtDate, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { showFreelancerHome } from "@/lib/freelancer-home";
import "@/app/fx.css";
import CrewInvoice, { type CrewInv } from "./CrewInvoice";
import { sendInvoice, voidInvoice } from "./actions";
import InvoiceGlance from "./InvoiceGlance";
import { summarize } from "@/lib/invoice-glance";

type Billable = { offer_id: string; labor_org: string; labor_name: string; event_name: string; job_position: string; work_date: string; hours: number; rate: number; amount: number };

export default async function Invoices({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const [{ data: b, error: bErr }, { data: inv, error: invErr }] = await Promise.all([
    s.supabase.rpc("billable_hours"),
    s.supabase.from("crew_invoices").select("id, number, lines, total, notes, status, paid_note, created_at, paid_at, orgs(name)").eq("user_id", s.user.id).order("created_at", { ascending: false }),
  ]);
  const ready = (b ?? []) as Billable[];
  const byOrg = new Map<string, Billable[]>();
  ready.forEach((x) => byOrg.set(x.labor_org, [...(byOrg.get(x.labor_org) ?? []), x]));
  const sent = (inv ?? []) as unknown as CrewInv[];
  const owed = sent.filter((i) => i.status === "sent").reduce((a, i) => a + Number(i.total), 0);
  const paid = sent.filter((i) => i.status === "paid").reduce((a, i) => a + Number(i.total), 0);
  // At a glance (owner request): adds what the stats below don't show. Crew invoices have no due date, so "unpaid over
  // 30 days" stands in for overdue. Read-only, from the invoices already loaded.
  const g = summarize(sent as unknown as { total: number; status: string; created_at: string; paid_at: string | null }[]);
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/invoices" title="Invoices">
      <div className={showFreelancerHome(s) ? "fx" : undefined}>
      <div className="head"><div><h1>Invoices</h1><p className="sub">Bill labor companies for the hours they approved.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <div className="sim-note">Live billing is off for the pilot. Invoices are recorded in the app only. Nothing is emailed or paid out, and &quot;paid&quot; means the company recorded a payment made outside the app.</div>
      {!invErr && <InvoiceGlance create={{ label: "New invoice", href: "/invoices#bill" }} cards={[
        { key: "stale", label: "Unpaid over 30 days", tally: g.stale, href: "/invoices#sent", tone: "danger" },
        { key: "collected", label: "Paid, last 30 days", tally: g.paid30, href: "/invoices#sent", tone: "good" },
      ]} />}
      <div className="grid g3 sec" data-testid="invoice-stats">
        <div className="box stat"><span className="small mut">Ready to bill</span><b>{bErr ? "—" : money(ready.reduce((a, x) => a + Number(x.amount), 0))}</b></div>
        <div className="box stat"><span className="small mut">Open</span><b data-testid="stat-open">{invErr ? "—" : money(owed)}</b></div>
        <div className="box stat"><span className="small mut">Recorded paid</span><b>{invErr ? "—" : money(paid)}</b></div>
      </div>
      <section className="box sec" id="bill">
        <div className="bh"><h2>Approved hours not billed yet</h2></div>
        {bErr && <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load your approved hours. Refresh the page to try again.</div>}
        {!bErr && ready.length === 0 && <div className="empty">Nothing to bill. Hours show up here once the labor company approves them.</div>}
        {[...byOrg.entries()].map(([org, rows]) => (
          <form key={org} action={sendInvoice} className="sec" data-testid="bill-org" data-org={rows[0].labor_name}>
            <b>{rows[0].labor_name}</b>
            <table className="stack" style={{ marginTop: 6 }}><thead><tr><th></th><th>Shift</th><th className="num">Hours</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
              <tbody>{rows.map((x) => (
                <tr key={x.offer_id} data-testid="billable"><td><input type="checkbox" name="offer" value={x.offer_id} defaultChecked aria-label="Include" data-testid="bill-pick" /></td>
                  <td data-l="Shift">{x.event_name} · {x.job_position} · {fmtDate(x.work_date)}</td><td data-l="Hours" className="num">{Number(x.hours)}</td><td data-l="Rate" className="num">{money(x.rate)}</td><td data-l="Amount" className="num">{money(x.amount)}</td></tr>
              ))}</tbody></table>
            <div className="inl" style={{ marginTop: 8 }}>
              <label className="f" style={{ flex: 2 }}>Note (optional)<input name="notes" maxLength={1000} placeholder="e.g. Payment by direct deposit, net 15" data-testid="bill-notes" /></label>
              <button className="btn pri" data-testid="send-invoice">Send invoice</button>
            </div>
          </form>
        ))}
      </section>
      <section className="box sec" id="sent">
        <div className="bh"><h2>Sent invoices</h2></div>
        {invErr && <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load your invoices. Refresh the page to try again.</div>}
        {!invErr && sent.length === 0 && <div className="empty">No invoices sent yet.</div>}
        <div className="list">{sent.map((i) => (
          <CrewInvoice key={i.id} inv={i} who={`to ${i.orgs?.name ?? "labor company"}`}>
            {i.status === "sent" && <form action={voidInvoice} style={{ marginTop: 6 }}><input type="hidden" name="invoice" value={i.id} /><button className="btn sm" data-testid="void-invoice">Void</button></form>}
          </CrewInvoice>
        ))}</div>
      </section>
      </div>
    </Shell>
  );
}
