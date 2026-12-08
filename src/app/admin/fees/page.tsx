import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";
import { myAdmin } from "@/lib/admin";
import { CAT, day, money } from "@/lib/memberships";
import { saveFeeRule } from "./actions";

// Revenue & Billing (Phase 4 part): payment provider status, platform fee rules with a calculator, and the provider sync queue.
type Rule = { id: string; service: string; category: string | null; kind: string; value: number; min_fee: number | null; max_fee: number | null;
  starts_on: string | null; ends_on: string | null; active: boolean; note: string | null };
type Status = { provider: string; held: number; promo_redemptions: number; payers: { payer: string; name: string }[];
  recent: { at: string; event: string; name: string | null; status: string; plan: string | null; price: string | null; sub_status: string | null }[] };
type Revenue = { provider: string; collected: number; billing_queue_held: number;
  membership: { paying: number; monthly: number; trials: number; complimentary: number; paused: number; by_plan: { plan: string; n: number; monthly: number | null }[] };
  marketplace: { client_invoices_sent: number; client_invoices_marked_paid: number; labor_invoices: number; crew_invoices: number; fees_would_apply: number };
  ads: { agreements_signed: number; invoiced: number; outstanding: number } };
type Fee = { fee: number; net: number; source: string; category: string };

const SERVICE: Record<string, string> = { completed_payment: "Completed payments (invoices paid)", gig_booking: "Gig bookings (freelancers)",
  labor_booking: "Labor bookings (crew from a labor company)", marketplace_sale: "Marketplace sales", rental: "Gear rentals", evaluation: "Paid evaluations", class: "Classes and training" };
const kindText = (r: Rule) => (r.kind === "percent" ? `${Number(r.value)}%` : r.kind === "hourly" ? `${money(r.value)}/hour` : `${money(r.value)} each`)
  + (r.min_fee !== null ? `, min ${money(r.min_fee)}` : "") + (r.max_fee !== null ? `, max ${money(r.max_fee)}` : "");

function RuleFields({ r }: { r?: Rule }) {
  return <>
    {r && <input type="hidden" name="id" value={r.id} />}
    <label className="f">Service<select name="service" defaultValue={r?.service ?? "gig_booking"}>{Object.entries(SERVICE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
    <label className="f">Account type<select name="category" defaultValue={r?.category ?? ""}><option value="">Everyone</option>{Object.entries(CAT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
    <label className="f">Fee type<select name="kind" defaultValue={r?.kind ?? "percent"}><option value="percent">Percent of amount</option><option value="fixed">Fixed per transaction</option><option value="hourly">Per booked hour</option></select></label>
    <label className="f">Value<input name="value" type="number" min={0} step="0.01" required defaultValue={r?.value ?? ""} /></label>
    <label className="f">Minimum fee ($)<input name="min" type="number" min={0} step="0.01" defaultValue={r?.min_fee ?? ""} /></label>
    <label className="f">Maximum fee ($)<input name="max" type="number" min={0} step="0.01" defaultValue={r?.max_fee ?? ""} /></label>
    <label className="f">Starts<input name="starts_on" type="date" defaultValue={r?.starts_on ?? ""} /></label>
    <label className="f">Ends<input name="ends_on" type="date" defaultValue={r?.ends_on ?? ""} /></label>
    <label className="f full">Note<input name="note" defaultValue={r?.note ?? ""} maxLength={200} /></label>
    <label className="f row small" style={{ gap: 6 }}><input type="checkbox" name="active" value="1" defaultChecked={r?.active ?? true} style={{ width: "auto" }} /> Active</label>
  </>;
}

export default async function Fees({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const adm = await myAdmin();
  const canBill = !!adm?.permissions.includes("billing");
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/fees" title="Revenue & Billing">
      <div className="head"><div><h1>Revenue &amp; Billing</h1><p className="sub">What MyAVSpace has collected, what it would bill, platform fees, promo codes and payment syncing.</p></div>
        <a className="btn sm" href="/admin/promos">Promo codes</a></div>
      <Flash msg={sp.msg} err={sp.err} />{c}
    </Shell>);
  const today = new Date(); const yFrom = sp.rfrom && /^\d{4}-\d{2}-\d{2}$/.test(sp.rfrom) ? sp.rfrom : `${today.getFullYear()}-01-01`;
  const yTo = sp.rto && /^\d{4}-\d{2}-\d{2}$/.test(sp.rto) ? sp.rto : today.toISOString().slice(0, 10);
  const [{ data: rulesData, error }, { data: st }, { data: revData }] = await Promise.all([s.supabase.rpc("admin_fee_rules"), s.supabase.rpc("admin_billing_status"),
    s.supabase.rpc("admin_revenue", { p_from: yFrom, p_to: yTo })]);
  const rev = revData as Revenue | null;
  if (error || !st) return shell(<div className="empty">Your admin role doesn&apos;t include billing.</div>);
  const rules = (rulesData ?? []) as Rule[];
  const status = st as Status;
  let preview: Fee | null = null;
  if (sp.payer && sp.service) {
    const { data } = await s.supabase.rpc("admin_fee_preview", { p_payer: sp.payer, p_service: sp.service, p_amount: Number(sp.amount || 0), p_hours: Number(sp.hours || 0) });
    preview = data as Fee | null;
  }
  return shell(<>
    <section className="box sec sc-bar" data-testid="provider-status">
      <span className="qz-ico sc-ico"><LucideIcon name="external-link" size={18} /></span>
      <div style={{ flex: 1, minWidth: 220 }}><b>Payment provider: {status.provider === "none" ? <span className="chip amber">Not connected</span> : <span className="chip green">{status.provider}</span>}</b>
        <div className="small mut">Nothing is charged and nothing is marked paid. {status.held} membership update{status.held === 1 ? "" : "s"} waiting to send once Stripe (or another provider) is connected; each goes once.</div></div>
    </section>

    {rev && <section className="box sec" id="revenue" data-testid="revenue">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}><h2 style={{ margin: 0 }}>Revenue</h2>
        <form className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "flex-end" }} action="/admin/fees#revenue">
          <label className="small">From<input type="date" name="rfrom" defaultValue={yFrom} /></label><label className="small">To<input type="date" name="rto" defaultValue={yTo} /></label>
          <button className="btn sm">Apply</button></form></div>
      <div className="rpt-tiles rev-tiles" style={{ marginTop: 12 }}>
        <div className="rpt-tile"><span className="small mut">Collected by MyAVSpace</span><b>{money(rev.collected)}</b><span className="small mut">{rev.provider === "none" ? "No payment provider connected yet" : rev.provider}</span></div>
        <div className="rpt-tile"><span className="small mut">Memberships would bill</span><b>{money(rev.membership.monthly)}/mo</b><span className="small mut">{rev.membership.paying} paying · {rev.membership.trials} on trial · {rev.membership.complimentary} complimentary</span></div>
        <div className="rpt-tile"><span className="small mut">Platform fees that would apply</span><b>{money(rev.marketplace.fees_would_apply)}</b><span className="small mut">on client invoices marked paid in this period</span></div>
        <div className="rpt-tile"><span className="small mut">Advertising invoiced</span><b>{money(rev.ads.invoiced)}</b><span className="small mut">{money(rev.ads.outstanding)} outstanding · {money(rev.ads.agreements_signed)} in agreements</span></div>
      </div>
      <p className="small mut">Money between members recorded in MyAVSpace (not processed by it): client invoices sent {money(rev.marketplace.client_invoices_sent)}, marked paid {money(rev.marketplace.client_invoices_marked_paid)}; labor company invoices {money(rev.marketplace.labor_invoices)}; crew invoices {money(rev.marketplace.crew_invoices)}.</p>
      {rev.membership.by_plan.length > 0 && <table className="sc-table small"><thead><tr><th>Plan (active)</th><th>Accounts</th><th>Would bill per month</th></tr></thead>
        <tbody>{rev.membership.by_plan.map((b) => <tr key={b.plan}><td>{b.plan}</td><td>{b.n}</td><td>{money(b.monthly ?? 0)}</td></tr>)}</tbody></table>}
      {rev.provider === "none" && <p className="small"><b>Reminder:</b> Stripe isn&apos;t set up yet, so nothing here is real income. Activity charts are under <a href="/admin/reports">Reports &amp; Analytics</a>.</p>}
    </section>}

    <section className="box sec" id="calc"><h2 style={{ marginTop: 0 }}>Fee calculator</h2>
      <p className="small mut" style={{ marginTop: 0 }}>Order: a fee waiver on the account wins; then the account&apos;s plan (usage % on completed payments, booking fee on bookings); then the most specific active rule below.</p>
      <form className="form" action="/admin/fees#calc">
        <label className="f">Account<select name="payer" defaultValue={sp.payer ?? ""} required><option value="">Choose…</option>{status.payers.map((p) => <option key={p.payer} value={p.payer}>{p.name}</option>)}</select></label>
        <label className="f">Service<select name="service" defaultValue={sp.service ?? "gig_booking"}>{Object.entries(SERVICE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="f">Amount ($)<input name="amount" type="number" min={0} step="0.01" defaultValue={sp.amount ?? "1000"} /></label>
        <label className="f">Hours<input name="hours" type="number" min={0} step="0.25" defaultValue={sp.hours ?? "0"} /></label>
        <div className="row full"><button className="btn sm pri">Calculate</button></div>
      </form>
      {preview && <div className="bt-impact small" data-testid="fee-result"><LucideIcon name="circle-check" size={16} />
        <span><b>Fee {money(preview.fee)}</b> · they receive {money(preview.net)} · {preview.source} ({CAT[preview.category] ?? preview.category})</span></div>}
    </section>

    <section className="box sec" id="rules"><h2 style={{ marginTop: 0 }}>Fee rules</h2>
      <div className="sc-list">
        {rules.map((r) => <details key={r.id} className="acct" data-testid="fee-rule">
          <summary className="acct-sum"><span className="acct-who"><b>{SERVICE[r.service] ?? r.service}</b><span className="small mut" style={{ display: "block" }}>{kindText(r)}{r.note ? ` · ${r.note}` : ""}</span></span>
            <span className="acct-chips"><span className="chip">{r.category ? CAT[r.category] : "Everyone"}</span><span className={`chip ${r.active ? "green" : ""}`}>{r.active ? "Active" : "Off"}</span>
              {(r.starts_on || r.ends_on) && <span className="chip">{r.starts_on ? day(r.starts_on) : "…"} to {r.ends_on ? day(r.ends_on) : "…"}</span>}</span></summary>
          {canBill && <div className="acct-body"><form action={saveFeeRule} className="form"><RuleFields r={r} /><div className="row full"><button className="btn sm pri">Save rule</button></div></form></div>}
        </details>)}
        {!rules.length && <div className="empty">No fee rules yet. Plan usage fees (for example 3% of completed payments) still apply through the plans.</div>}
      </div>
      {canBill && <details className="acct" style={{ marginTop: 10 }}><summary className="acct-sum"><b><LucideIcon name="package" size={16} /> New fee rule</b></summary>
        <div className="acct-body"><form action={saveFeeRule} className="form"><RuleFields /><div className="row full"><button className="btn sm pri" data-testid="fee-create">Create rule</button></div></form></div></details>}
    </section>

    <section className="box sec"><h2 style={{ marginTop: 0 }}>Waiting to sync with the payment provider</h2>
      <div className="sc-scroll"><table className="sc-table"><thead><tr><th>When</th><th>Account</th><th>Update</th><th>Plan</th><th>Status</th></tr></thead><tbody>
        {status.recent.map((o, i) => <tr key={i}><td>{day(o.at)}</td><td>{o.name ?? "—"}</td><td className="small">{o.event}</td>
          <td className="small">{o.plan ?? "—"}{o.price ? ` · ${money(o.price)}` : ""}{o.sub_status ? ` · ${o.sub_status}` : ""}</td><td><span className="chip amber">{o.status}</span></td></tr>)}
        {!status.recent.length && <tr><td colSpan={5} className="mut">Nothing waiting.</td></tr>}
      </tbody></table></div>
    </section>
  </>);
}
