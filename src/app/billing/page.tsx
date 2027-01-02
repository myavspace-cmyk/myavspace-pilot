// Invoices for companies: everything coming in and going out in one list (src/app/invoices/hub). Access is unchanged:
// the same queries, row security and role checks as before (src/lib/invoice-hub-data.ts). Bill rates stay below.
import Link from "next/link";
import Shell, { money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { companyStaff } from "@/lib/company-scope";
import { requireUser } from "@/lib/session";
import { denyInhouseTech } from "@/lib/office-guard";
import { todayIn } from "@/lib/invoice-glance";
import { sum, type Dir } from "@/lib/invoice-hub";
import { companyInvoices } from "@/lib/invoice-hub-data";
import InvoiceHub, { type Next } from "@/app/invoices/hub/InvoiceHub";
import NewMenu from "@/app/invoices/hub/NewMenu";
import { saveBillRate } from "./labor-actions";

type Rate = { id: string; position: string; rate: number; min_hours: number | null };
type Approved = { event_id: string; amount: number | string; events: { name: string; end_date: string | null; start_date: string | null; production_org: string } | null };

export default async function Billing({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  await denyInhouseTech(s);
  const sb = s.supabase;
  const today = todayIn();
  const inv = await companyInvoices(s);
  const { outside } = inv;
  const laborAdmin = outside?.role === "admin";
  const [rateRes, todo, approved] = await Promise.all([
    outside ? sb.from("labor_bill_rates").select("id, position, rate, min_hours").eq("labor_org", outside.org_id).is("removed_at", null).order("position") : Promise.resolve({ data: [] }),
    laborAdmin ? sb.rpc("action_items") : Promise.resolve({ data: [] }),
    inv.writes.size ? sb.from("quotes").select("event_id, amount, events!inner(name, start_date, end_date, production_org)").eq("status", "approved").in("events.production_org", [...inv.writes]).limit(200) : Promise.resolve({ data: [] }),
  ]);
  const rates = (rateRes.data ?? []) as Rate[];
  // What to bill next. Labor companies: a past show with approved hours that aren't billed. Production: a past show
  // whose approved quote isn't fully billed yet. Nothing is suggested if the invoices couldn't be loaded.
  let next: Next | null = null;
  const bills = ((todo.data ?? []) as { kind: string; event_name: string; link: string }[]).filter((t) => t.kind === "labor_bill");
  if (bills.length) next = { title: `${bills[0].event_name} is ready to bill`, text: "Your crew’s hours are approved and not on an invoice yet.", button: "Make invoice", href: bills[0].link, more: bills.length - 1 };
  else if (!inv.problems.length && !inv.full) {
    const left = ((approved.data ?? []) as unknown as Approved[]).filter((q) => (q.events?.end_date ?? q.events?.start_date ?? today) < today)
      .map((q) => ({ q, billed: sum(inv.list.filter((i) => i.source === "client" && i.dir === "in" && i.href === `/events/${q.event_id}/money`).map((i) => i.total)) })).filter((x) => x.billed < Number(x.q.amount));
    if (left.length) next = { title: `${left[0].q.events?.name ?? "A show"} isn’t fully billed`, text: `The approved quote is ${money(left[0].q.amount)} and ${money(left[0].billed)} is on invoices.`, button: "Open show", href: `/events/${left[0].q.event_id}/money`, more: left.length - 1 };
  }
  const dirs: Dir[] = [...(inv.hasIn ? ["in" as const] : []), ...(inv.hasOut ? ["out" as const] : [])];
  const items = [
    ...(laborAdmin ? [{ href: "/events", label: "Bill for approved hours", hint: "Pick a show on MyAVSpace" }] : []),
    ...(inv.writes.size ? [{ href: "/events", label: "Invoice a show", hint: "Starts from its approved quote" }] : []),
    ...(inv.docAdmin ? [{ href: "/billing/quotes/new?kind=invoice", label: "Write an invoice", hint: "For any client" }, { href: "/billing/quotes/new?kind=quote", label: "Write a quote", hint: "For any client" }] : []),
  ];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/billing" title="Invoices">
      <div className="head"><div><h1>Invoices</h1><p className="sub">{inv.hasIn ? "What you’re owed, what you owe, and what to do next." : "What you owe and what you’ve paid."}</p></div>
        <div className="row ih-head">{inv.docAdmin && <Link className="btn" href="/billing/quotes" data-testid="client-docs-link">Client quotes</Link>}<NewMenu items={items} /></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <InvoiceHub base="/billing" list={inv.list} problems={inv.problems} full={inv.full} dirs={dirs} label={dirs[0] === "in" ? "You’re owed" : "You owe"} today={today} sp={sp} next={{ in: next }} />
      <p className="small mut" style={{ marginTop: 12 }}>No money moves through MyAVSpace during the pilot. &quot;Paid&quot; records a payment made outside the app.</p>
      {outside && (
        <section className="box sec" data-testid="bill-rates" id="bill-rates">
          <div className="bh"><h2>Bill rates</h2><span className="small mut">What {outside.orgs.name} charges production companies. Only your company sees this.</span></div>
          {rates.length === 0 && <div className="empty">No bill rates yet. Add a rate per position; invoices fill in from them.</div>}
          {rates.length > 0 && <table className="stack"><thead><tr><th>Position</th><th>Rate / hour</th><th>Minimum hours</th>{laborAdmin && <th></th>}</tr></thead><tbody>
            {rates.map((r) => laborAdmin ? (
              <tr key={r.id} data-testid="bill-rate-row"><td data-l="Position"><b>{r.position}</b></td>
                <td data-l="Rate / hour" colSpan={3}><form action={saveBillRate} className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  <input type="hidden" name="org" value={outside.org_id} /><input type="hidden" name="position" value={r.position} />
                  <input name="rate" type="number" min="0" step="0.01" defaultValue={r.rate} aria-label={`Rate for ${r.position}`} style={{ width: 100 }} />
                  <input name="min" type="number" min="0" max="24" step="0.5" defaultValue={r.min_hours ?? ""} placeholder="none" aria-label={`Minimum hours for ${r.position}`} style={{ width: 90 }} />
                  <button className="btn sm">Save</button><span className="small mut">Clear the rate to remove</span></form></td></tr>
            ) : (
              <tr key={r.id}><td data-l="Position">{r.position}</td><td data-l="Rate / hour">{money(r.rate)}</td><td data-l="Minimum hours">{r.min_hours ?? "—"}</td></tr>))}
          </tbody></table>}
          {laborAdmin && <form action={saveBillRate} className="inl" style={{ marginTop: 10 }} data-testid="add-bill-rate">
            <input type="hidden" name="org" value={outside.org_id} />
            <label className="f">Position<input name="position" maxLength={120} required placeholder="e.g. A1 Audio Engineer" data-testid="rate-position" /></label>
            <label className="f short">Rate / hour<input name="rate" type="number" min="1" step="0.01" required data-testid="rate-amount" /></label>
            <label className="f short">Min. hours<input name="min" type="number" min="0" max="24" step="0.5" placeholder="none" /></label>
            <button className="btn sm pri" data-testid="rate-add">Add rate</button></form>}
          <p className="small mut" style={{ margin: "8px 0 0" }}>Rates match a show&apos;s position names (capitals don&apos;t matter). A shift shorter than the minimum is billed at the minimum.</p>
        </section>
      )}
    </Shell>
  );
}
