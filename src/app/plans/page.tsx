import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Shell, { Chip, fmtDate, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { annualText, priceText, type Plan } from "@/lib/plans";
import { aiAllowance } from "@/lib/ai-plan";
import { cancelPlan, choosePlan, redeemPromo } from "./actions";

type Sub = { plan: string; status: string; started_on: string; renews_on: string | null; trial_ends: string | null; billing_interval: string; locked_price: number | null; discount_pct: number | null; discount_amount: number | null; discount_until: string | null; comp_until: string | null };
type Charge = { id: string; on_date: string; descr: string; amount: number };

export default async function Plans({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const m = s.memberships[0];
  const acct = m ? m.orgs.kind : "free";
  const payer = m ? m.org_id : s.user.id;
  const can = !m || m.role === "admin";
  const [{ data: sub }, { data: ch }, { data: cat }] = await Promise.all([
    s.supabase.from("sandbox_plans").select("plan, status, started_on, renews_on, trial_ends, billing_interval, locked_price, discount_pct, discount_amount, discount_until, comp_until").eq("payer", payer).maybeSingle(),
    can ? s.supabase.from("sandbox_charges").select("id, on_date, descr, amount").eq("payer", payer).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
    s.supabase.rpc("plan_catalog"),
  ]);
  const catalog = (cat ?? []) as Plan[];
  const todayEt = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const cur = sub as Sub | null;
  const active = cur && !["canceled", "expired"].includes(cur.status) ? cur.plan : null;
  const plans = catalog.filter((p) => p.acct === acct && p.status === "active" && (!p.promo || !p.promo_ends || p.promo_ends >= todayEt));
  const curPlan = catalog.find((p) => p.code === active);
  const charges = (ch ?? []) as Charge[];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/plans" title="Plans & Billing">
      <div className="head"><div><h1>Plans &amp; Billing</h1><p className="sub">{can ? "Your plan, renewal date and billing history." : `Your access is included in ${m!.orgs.name}'s plan.`}</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <div className="sim-note" data-testid="billing-sandbox">🧪 <b>Billing sandbox.</b> Live charges are off. Nothing here charges a real card, and everyone keeps full pilot access whatever plan is picked.</div>
      <section className="box sec" data-testid="current-plan">
        <div className="bh"><h2>Current plan</h2>{cur && <Chip s={cur.status === "canceled" ? "declined" : cur.status === "trial" ? "pending" : "approved"} label={cur.status === "trial" ? "free trial" : cur.status} />}</div>
        {curPlan ? (
          <p style={{ margin: 0 }}><b data-testid="plan-name">{curPlan.name}</b> · {cur?.locked_price !== null && cur?.locked_price !== undefined && !Number(curPlan.pct) ? `$${Number(cur.locked_price).toFixed(2)}/${cur.billing_interval === "year" ? "year" : "month"}` : priceText(curPlan)}{cur?.trial_ends ? ` · trial ends ${fmtDate(cur.trial_ends)}` : ""}{cur?.renews_on ? ` · renews ${fmtDate(cur.renews_on)}` : ""}</p>
        ) : null}
        {curPlan && cur && ((cur.discount_pct || cur.discount_amount) && (!cur.discount_until || cur.discount_until >= todayEt)) ? (
          <p className="small" style={{ margin: "6px 0 0" }} data-testid="plan-discount">Discount: {cur.discount_pct ? `${Number(cur.discount_pct)}% off` : `$${Number(cur.discount_amount).toFixed(2)} off`}{cur.discount_until ? ` until ${fmtDate(cur.discount_until)}` : ""}</p>
        ) : null}
        {curPlan && cur?.comp_until && cur.comp_until >= todayEt ? <p className="small" style={{ margin: "6px 0 0" }}>Complimentary until {fmtDate(cur.comp_until)}</p> : null}
        {!curPlan && <p style={{ margin: 0 }}><b data-testid="plan-name">Pilot access</b> · free while the pilot runs{cur?.status === "canceled" ? " (your last plan was canceled)" : ""}</p>}
        {can && curPlan && <form action={cancelPlan} style={{ marginTop: 8 }}><button className="btn sm" data-testid="cancel-plan">Cancel plan</button></form>}
        {can && curPlan && <form action={redeemPromo} className="row" style={{ gap: 6, marginTop: 10, flexWrap: "wrap" }} data-testid="promo-form">
          <input name="code" placeholder="Promo code" required maxLength={32} aria-label="Promo code" style={{ flex: "0 1 200px", textTransform: "uppercase" }} />
          <button className="btn sm">Apply code</button></form>}
      </section>
      <div className="grid sec" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>{plans.map((p) => (
        <section key={p.code} className="box" data-testid="plan-card" data-plan={p.code}>
          <div className="bh"><h2>{p.name}</h2>{active === p.code && <Chip s="approved" label="current" />}</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{priceText(p)}</div>
          {annualText(p) && <div className="small mut">or {annualText(p)} (2 months free)</div>}
          {p.description && <p className="small" style={{ margin: "6px 0 0" }}>{p.description}</p>}
          <ul className="small">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
          {(() => {
            const ai = aiAllowance(p.limits);
            return ai && <div className="small" data-testid="ai-plan-allowance">
              <b>AI Assistant allowance</b> · {ai.advanced ? "Advanced" : "Basic"}
              <div>{ai.voiceMinutes} voice minutes and {ai.textMessages} text messages per {acct === "production" || acct === "labor" ? "licensed seat" : "account"} per month.</div>
              <div>Included with this plan at no additional charge.</div>
              <div className="mut">Usage limits and expanded AI features are pending activation.</div>
            </div>;
          })()}
          {(Number(p.price) > 0 || Number(p.annual_price) > 0 || Number(p.pct) > 0) &&
            <div className="small" data-testid="external-agent-benefit"><b>Paid-plan benefit</b> · Connect your own AI agent to read your permitted schedule and quote statuses when enabled.</div>}
          {p.pct ? <div className="small mut">Quotes and unpaid invoices never trigger a fee.</div> : null}
          {can && !(active === p.code && cur?.billing_interval !== "year") && <form action={choosePlan} style={{ marginTop: 8 }}><input type="hidden" name="plan" value={p.code} />
            <button className="btn pri sm" data-testid="choose-plan">{p.trial_days && !cur ? `Start ${p.trial_days}-day free trial` : `Switch to ${p.name}`}</button></form>}
          {can && annualText(p) && !(active === p.code && cur?.billing_interval === "year") && <form action={choosePlan} style={{ marginTop: 6 }}><input type="hidden" name="plan" value={p.code} /><input type="hidden" name="interval" value="year" />
            <button className="btn sm" data-testid="choose-annual">Pay yearly</button></form>}
        </section>
      ))}</div>
      {can && (
        <section className="box sec" data-testid="charges">
          <div className="bh"><h2>Billing history (sandbox)</h2></div>
          {charges.length === 0 ? <div className="empty">No charges. Paid plans add a simulated line here.</div> : (
            <table className="stack"><thead><tr><th>Date</th><th>Description</th><th className="num">Amount</th></tr></thead>
              <tbody>{charges.map((c) => <tr key={c.id} data-testid="charge"><td data-l="Date">{fmtDate(c.on_date)}</td><td data-l="Description">{c.descr}</td><td data-l="Amount" className="num">{money(c.amount)}</td></tr>)}</tbody></table>
          )}
        </section>
      )}
    </Shell>
  );
}
