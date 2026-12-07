"use client";
import { useState } from "react";
import { FIELDS } from "@/lib/batch";

type PlanOpt = { code: string; name: string; acct: string; annual: boolean };

// One account: pick a change, fill only what it needs, give a reason, apply now or on a date.
export default function SingleAction({ payer, actions, plans, action }: { payer: string; actions: Record<string, string>; plans: PlanOpt[]; action: (f: FormData) => Promise<void> }) {
  const [a, setA] = useState(Object.keys(actions)[0]);
  const show = (k: string) => (FIELDS[a] ?? []).includes(k);
  return (
    <form action={action} className="form" data-testid="single-action">
      <input type="hidden" name="payer" value={payer} />
      <label className="f">Change<select name="action" value={a} onChange={(e) => setA(e.target.value)}>{Object.entries(actions).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      {show("plan") && <label className="f">Plan<select name="plan" required>{plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select></label>}
      {show("interval") && <label className="f">Billing<select name="interval" defaultValue=""><option value="">Keep current</option><option value="month">Monthly</option><option value="year">Annual</option></select></label>}
      {show("until") && <label className="f">Until<input type="date" name="until" required /></label>}
      {show("until_opt") && <label className="f">Until (optional)<input type="date" name="until_opt" /></label>}
      {show("code") && <label className="f">Promo code<input name="code" required maxLength={32} style={{ textTransform: "uppercase" }} /></label>}
        {show("days") && <label className="f">Extra days<input type="number" name="days" min={1} max={365} required /></label>}
      {show("pct") && <label className="f">Percent off<input type="number" name="pct" min={0} max={100} step="0.01" /></label>}
      {show("amount") && <label className="f">Amount off ($ per billing period)<input type="number" name="amount" min={0} step="0.01" /></label>}
      {show("auto_renew") && <label className="f">Auto-renew<select name="auto_renew" defaultValue=""><option value="">Keep</option><option value="on">On</option><option value="off">Off</option></select></label>}
      {show("renews_on") && <label className="f">Renews on<input type="date" name="renews_on" /></label>}
      {show("expires_on") && <label className="f">Expires on<input type="date" name="expires_on" /></label>}
      {show("consent") && <label className="f full row small" style={{ gap: 6 }}><input type="checkbox" name="consent" value="1" style={{ width: "auto" }} /> Customer agreed to any price increase (otherwise schedule it 30+ days ahead)</label>}
      {show("start_trial") && <label className="f full row small" style={{ gap: 6 }}><input type="checkbox" name="start_trial" value="1" style={{ width: "auto" }} /> Start the plan&apos;s free trial</label>}
      <label className="f">Effective date (blank = now)<input type="date" name="effective_on" /></label>
      <label className="f full">Reason (recorded)<input name="reason" required minLength={3} maxLength={400} /></label>
      <div className="row full"><button className="btn sm pri">Save change</button><span className="small mut">Billing is off: nothing is charged.</span></div>
    </form>
  );
}
