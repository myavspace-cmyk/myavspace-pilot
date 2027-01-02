// Invoices for freelancers: one list of crew and outside invoices (src/app/invoices/hub), plus billing approved hours.
import Link from "next/link";
import Shell, { fmtDate, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { featureOn } from "@/lib/flags";
import { todayIn } from "@/lib/invoice-glance";
import { sum } from "@/lib/invoice-hub";
import { ownInvoices } from "@/lib/invoice-hub-data";
import InvoiceHub from "./hub/InvoiceHub";
import NewMenu from "./hub/NewMenu";
import { sendInvoice } from "./actions";
import "@/app/fx.css";

type Billable = { offer_id: string; labor_org: string; labor_name: string; event_name: string; job_position: string; work_date: string; hours: number; rate: number; amount: number };

export default async function Invoices({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  // Invoices to companies outside MyAVSpace (switch "outside_invoices"; freelancers only, checked by the database).
  const outsideOn = featureOn("outside_invoices");
  const [{ data: b, error: bErr }, inv, { data: oa }] = await Promise.all([s.supabase.rpc("billable_hours"), ownInvoices(s), outsideOn ? s.supabase.rpc("outside_invoice_allowed") : Promise.resolve({ data: false })]);
  const ready = (b ?? []) as Billable[];
  const byOrg = new Map<string, Billable[]>();
  ready.forEach((x) => byOrg.set(x.labor_org, [...(byOrg.get(x.labor_org) ?? []), x]));
  const next = ready.length ? { title: `${ready.length} approved shift${ready.length === 1 ? " is" : "s are"} ready to bill`, text: `${money(sum(ready.map((x) => Number(x.amount))))} in total. Check the hours and send.`, button: "Check hours", href: "/invoices#bill" } : null;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/invoices" title="Invoices">
      <div className={showFreelancerHome(s) ? "fx" : undefined}>
      <div className="head"><div><h1>Invoices</h1><p className="sub">What you&apos;re owed and what you&apos;ve been paid.</p></div>
        <div className="row ih-head"><NewMenu items={[...(ready.length ? [{ href: "/invoices#bill", label: "Bill approved hours", hint: "For a company on MyAVSpace" }] : []), ...(outsideOn && oa === true ? [{ href: "/invoices/outside/new", label: "Invoice another client", hint: "Email it or download a PDF" }] : [])]} /></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <InvoiceHub base="/invoices" list={inv.list} problems={inv.problems} full={inv.full} dirs={["in"]} label="You’re owed" today={todayIn()} sp={sp} next={{ in: next }}>
      {(bErr || ready.length > 0) && <section className="box" id="bill">
        <div className="bh"><h2>Approved hours not billed yet</h2></div>
        {bErr && <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load your approved hours. Refresh the page to try again.</div>}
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
      </section>}
      </InvoiceHub>
      {outsideOn && oa === true && (
        <section className="box sec" id="outside" data-testid="outside-invoices">
          <div className="bh"><h2>Outside clients</h2><Link className="btn sm" href="/invoices/outside/new" data-testid="outside-new">+ Invoice an outside company</Link></div>
          <p className="small mut">Bill companies that aren&apos;t on MyAVSpace. Those invoices are in the list above.</p>
        </section>
      )}
      <p className="small mut" style={{ marginTop: 12 }}>No money moves through MyAVSpace during the pilot. &quot;Paid&quot; means a payment made outside the app was recorded.</p>
      </div>
    </Shell>
  );
}
