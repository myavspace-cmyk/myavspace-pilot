import Shell, { Chip, fmtDate, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { PLANS, priceText } from "@/lib/plans";
import { cancelPlan, choosePlan } from "./actions";

type Sub = { plan: string; status: string; started_on: string; renews_on: string | null; trial_ends: string | null };
type Charge = { id: string; on_date: string; descr: string; amount: number };

export default async function Plans({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const m = s.memberships[0];
  const acct = m ? m.orgs.kind : "free";
  const payer = m ? m.org_id : s.user.id;
  const can = !m || m.role === "admin";
  const [{ data: sub }, { data: ch }] = await Promise.all([
    s.supabase.from("sandbox_plans").select("plan, status, started_on, renews_on, trial_ends").eq("payer", payer).maybeSingle(),
    can ? s.supabase.from("sandbox_charges").select("id, on_date, descr, amount").eq("payer", payer).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  const cur = sub as Sub | null;
  const active = cur && cur.status !== "canceled" ? cur.plan : null;
  const plans = PLANS.filter((p) => p.acct === acct);
  const curPlan = PLANS.find((p) => p.code === active);
  const charges = (ch ?? []) as Charge[];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/plans" title="Plans & Billing">
      <div className="head"><div><h1>Plans &amp; Billing</h1><p className="sub">{can ? "Your plan, renewal date and billing history." : `Your access is included in ${m!.orgs.name}'s plan.`}</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <div className="sim-note" data-testid="billing-sandbox">🧪 <b>Billing sandbox.</b> Live charges are off. Nothing here charges a real card, and everyone keeps full pilot access whatever plan is picked.</div>
      <section className="box sec" data-testid="current-plan">
        <div className="bh"><h2>Current plan</h2>{cur && <Chip s={cur.status === "canceled" ? "declined" : cur.status === "trial" ? "pending" : "approved"} label={cur.status === "trial" ? "free trial" : cur.status} />}</div>
        {curPlan ? (
          <p style={{ margin: 0 }}><b data-testid="plan-name">{curPlan.name}</b> · {priceText(curPlan)}{cur?.trial_ends ? ` · trial ends ${fmtDate(cur.trial_ends)}` : ""}{cur?.renews_on ? ` · renews ${fmtDate(cur.renews_on)}` : ""}</p>
        ) : <p style={{ margin: 0 }}><b data-testid="plan-name">Pilot access</b> · free while the pilot runs{cur?.status === "canceled" ? " (your last plan was canceled)" : ""}</p>}
        {can && curPlan && <form action={cancelPlan} style={{ marginTop: 8 }}><button className="btn sm" data-testid="cancel-plan">Cancel plan</button></form>}
      </section>
      <div className="grid sec" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>{plans.map((p) => (
        <section key={p.code} className="box" data-testid="plan-card" data-plan={p.code}>
          <div className="bh"><h2>{p.name}</h2>{active === p.code && <Chip s="approved" label="current" />}</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{priceText(p)}</div>
          <ul className="small">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
          {p.pct ? <div className="small mut">Quotes and unpaid invoices never trigger a fee.</div> : null}
          {can && active !== p.code && <form action={choosePlan} style={{ marginTop: 8 }}><input type="hidden" name="plan" value={p.code} />
            <button className="btn pri sm" data-testid="choose-plan">{p.trialMonths && !cur ? `Start ${p.trialMonths}-month free trial` : `Switch to ${p.name}`}</button></form>}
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
