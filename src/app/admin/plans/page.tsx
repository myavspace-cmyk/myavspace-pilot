import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";
import { myAdmin } from "@/lib/admin";
import { money, day } from "@/lib/memberships";
import { cancelPrice, duplicatePlan, savePlan, schedulePrice, setPlanStatus } from "./actions";
import { aiAllowance, centsInput } from "@/lib/ai-plan";

// Plans & pricing: the catalog members choose from. Edits apply to new subscribers; existing ones keep their locked price.
type Plan = { code: string; acct: string; name: string; description: string | null; monthly_price: number; annual_price: number | null; pct: number;
  booking_fee: { type?: string; value?: number }; trial_days: number; features: string[]; limits: Record<string, number>; ad_free: boolean; markets: string[];
  promo: boolean; promo_ends: string | null; status: string; sort: number; subscribers: number; legacy: number };
type Change = { id: string; plan_code: string; monthly_price: number; annual_price: number | null; pct: number; effective_on: string; applies_to_existing: boolean; status: string; note: string | null };

const ACCT: [string, string][] = [["free", "Freelancers"], ["production", "Production Companies"], ["labor", "Labor Providers"], ["planner", "Event Planners"]];
const price = (p: Plan) => (Number(p.pct) > 0 ? `${p.pct}% of completed payments` : Number(p.monthly_price) > 0 ? `${money(p.monthly_price)}/month` : "Free")
  + (p.annual_price !== null ? ` · ${money(p.annual_price)}/year` : "");

function PlanFields({ p, acct }: { p?: Plan; acct?: string }) {
  return <>
    {!p && <><input type="hidden" name="new" value="1" /><label className="f">For<select name="acct" defaultValue={acct}>{ACCT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label></>}
    {p && <input type="hidden" name="code" value={p.code} />}
    <label className="f">Name<input name="name" required defaultValue={p?.name} maxLength={80} /></label>
    <label className="f full">Description<input name="description" defaultValue={p?.description ?? ""} maxLength={600} /></label>
    <label className="f">Monthly price ($)<input name="monthly" type="number" min={0} step="0.01" defaultValue={p?.monthly_price ?? 0} /></label>
    <label className="f">Annual price ($, blank = none)<input name="annual" type="number" min={0} step="0.01" defaultValue={p?.annual_price ?? ""} placeholder="10 × monthly" /></label>
    <label className="f">Usage fee (% of completed payments)<input name="pct" type="number" min={0} max={50} step="0.01" defaultValue={p?.pct ?? 0} /></label>
    <label className="f">Free trial (days)<input name="trial_days" type="number" min={0} max={365} defaultValue={p?.trial_days ?? 0} /></label>
    <label className="f">Booking fee<select name="fee_type" defaultValue={p?.booking_fee?.type ?? ""}><option value="">None</option><option value="percent">Percent of booking</option><option value="fixed">Fixed per booking</option><option value="hourly">Per booked hour</option></select></label>
    <label className="f">Booking fee value<input name="fee_value" type="number" min={0} step="0.01" defaultValue={p?.booking_fee?.value ?? ""} /></label>
    <label className="f">Staff seats included<input name="seats" type="number" min={0} defaultValue={p?.limits?.seats ?? ""} /></label>
    <label className="f">Price per extra seat ($)<input name="extra_seat" type="number" min={0} step="0.01" defaultValue={p?.limits?.extra_seat ?? ""} /></label>
    <label className="f">Active events allowed (blank = unlimited)<input name="active_events" type="number" min={0} defaultValue={p?.limits?.active_events ?? ""} /></label>
    <label className="f">AI voice minutes per member per month<input name="ai_voice_minutes" type="number" min={0} max={9999} step={1} defaultValue={p?.limits?.ai_voice_minutes ?? ""} /></label>
    <label className="f">AI text messages per member per month<input name="ai_text_messages" type="number" min={0} max={9999} step={1} defaultValue={p?.limits?.ai_text_messages ?? ""} /></label>
    <label className="f">AI assistance level<select name="ai_advanced" defaultValue={p?.limits?.ai_advanced ?? ""}>
      <option value="">Not configured</option><option value="0">Basic</option><option value="1">Advanced</option>
    </select></label>
    <p className="small mut full">Optional AI offers are saved as plan settings. Purchases remain disabled until checkout and usage accounting are implemented.</p>
    <label className="f">Time pack minutes<input name="ai_pack_minutes" type="number" min={1} max={9999} step={1} defaultValue={p?.limits?.ai_pack_minutes ?? ""} placeholder="60" /></label>
    <label className="f">Time pack price ($, one-time)<input name="ai_pack_price" type="number" min="0.01" max="9999.99" step="0.01" defaultValue={centsInput(p?.limits?.ai_pack_price_cents)} placeholder="9.95" /></label>
    <label className="f">Time pack expiry (days, 0 = never)<input name="ai_pack_expiry_days" type="number" min={0} max={9999} step={1} defaultValue={p?.limits?.ai_pack_expiry_days ?? ""} placeholder="Choose expiry" /></label>
    <label className="f">AI Plus extra minutes/month<input name="ai_plus_minutes" type="number" min={1} max={9999} step={1} defaultValue={p?.limits?.ai_plus_minutes ?? ""} placeholder="60" /></label>
    <label className="f">AI Plus extra price ($/month)<input name="ai_plus_price" type="number" min="0.01" max="9999.99" step="0.01" defaultValue={centsInput(p?.limits?.ai_plus_price_cents)} placeholder="9.95" /></label>
    <label className="f">Markets (comma list, blank = everywhere)<input name="markets" defaultValue={(p?.markets ?? []).join(", ")} placeholder="Chicago, IL" /></label>
    <label className="f full">Features (one per line, shown to members)<textarea name="features" rows={4} defaultValue={(p?.features ?? []).join("\n")} /></label>
    <label className="f row small" style={{ gap: 6 }}><input type="checkbox" name="ad_free" value="1" defaultChecked={p?.ad_free ?? false} style={{ width: "auto" }} /> Ad-free (no paid ads for this plan)</label>
    <label className="f row small" style={{ gap: 6 }}><input type="checkbox" name="promo" value="1" defaultChecked={p?.promo ?? false} style={{ width: "auto" }} /> Promotional plan</label>
    <label className="f">Promotion ends<input name="promo_ends" type="date" defaultValue={p?.promo_ends ?? ""} /></label>
    <label className="f">Order<input name="sort" type="number" defaultValue={p?.sort ?? 0} /></label>
  </>;
}

export default async function Plans({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const adm = await myAdmin();
  const canBill = !!adm?.permissions.includes("billing");
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/memberships" title="Plans & pricing">
      <div className="head"><div><h1>Plans &amp; pricing</h1><p className="sub">The plans members can choose. Price edits apply to new subscribers; existing ones keep their price unless you schedule a change for them with notice.</p></div>
        <div className="row" style={{ gap: 8 }}><a className="btn sm" href="/admin/memberships">Memberships</a>
          {canBill && <a className="btn sm" href="/admin/ai-costs">AI actual costs</a>}</div></div>
      <Flash msg={sp.msg} err={sp.err} />{c}
    </Shell>);
  const { data, error } = await s.supabase.rpc("admin_plans");
  if (error || !data) return shell(<div className="empty">Your admin role doesn&apos;t include plans.</div>);
  const { plans, changes } = data as { plans: Plan[]; changes: Change[] };
  return shell(<>
    <div className="sim-note">Billing is off. Prices here drive what members see and what&apos;s recorded; nothing is charged until payments are connected and you switch them on.</div>
    {ACCT.map(([acct, label]) => (
      <section key={acct} className="box sec">
        <h2 style={{ marginTop: 0 }}>{label}</h2>
        <div className="sc-list">
          {plans.filter((p) => p.acct === acct).map((p) => (
            <details key={p.code} id={`p-${p.code}`} className="acct" data-testid="plan-row">
              <summary className="acct-sum">
                <span className="acct-who"><b>{p.name}</b><span className="small mut" style={{ display: "block" }}>{price(p)}{p.trial_days ? ` · ${p.trial_days}-day trial` : ""}</span></span>
                <span className="acct-chips">
                  <span className={`chip ${p.status === "active" ? "green" : p.status === "draft" ? "amber" : ""}`}>{p.status}</span>
                  {p.ad_free ? <span className="chip blue">Ad-free</span> : <span className="chip">Shows ads</span>}
                  {p.promo && <span className="chip purple">Promo{p.promo_ends ? ` to ${day(p.promo_ends)}` : ""}</span>}
                  {p.markets.length > 0 && <span className="chip">{p.markets.join(", ")}</span>}
                </span>
                <span className="small mut acct-date">{p.subscribers} subscriber{p.subscribers === 1 ? "" : "s"}{p.legacy ? ` · ${p.legacy} on legacy price` : ""}</span>
              </summary>
              <div className="acct-body">
                {canBill ? <>
                  <form action={savePlan} className="form"><PlanFields p={p} /><div className="row full"><button className="btn sm pri">Save plan</button></div></form>
                  <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                    <form action={duplicatePlan}><input type="hidden" name="code" value={p.code} /><button className="btn sm">Duplicate</button></form>
                    {p.status !== "active" && <form action={setPlanStatus}><input type="hidden" name="code" value={p.code} /><input type="hidden" name="status" value="active" /><button className="btn sm pri">Publish</button></form>}
                    {p.status !== "archived" && <form action={setPlanStatus}><input type="hidden" name="code" value={p.code} /><input type="hidden" name="status" value="archived" /><button className="btn sm">Archive</button></form>}
                  </div>
                  <form action={schedulePrice} className="form sc-perms" style={{ marginTop: 14 }}>
                    <b className="full">Schedule a price change</b>
                    <input type="hidden" name="code" value={p.code} />
                    <label className="f">New monthly ($)<input name="monthly" type="number" min={0} step="0.01" defaultValue={p.monthly_price} /></label>
                    <label className="f">New annual ($)<input name="annual" type="number" min={0} step="0.01" defaultValue={p.annual_price ?? ""} /></label>
                    <label className="f">New usage fee (%)<input name="pct" type="number" min={0} max={50} step="0.01" defaultValue={p.pct} /></label>
                    <label className="f">Effective on<input name="effective_on" type="date" required /></label>
                    <label className="f full row small" style={{ gap: 6 }}><input type="checkbox" name="existing" value="1" style={{ width: "auto" }} /> Also move existing subscribers to the new price (they&apos;re notified now; increases need 30 days&apos; notice; accounts with a kept legacy price are skipped)</label>
                    <label className="f full">Note<input name="note" maxLength={300} /></label>
                    <div className="row full"><button className="btn sm">Schedule</button></div>
                  </form>
                </> : <ul className="small">{p.features.map((x) => <li key={x}>{x}</li>)}</ul>}
              </div>
            </details>
          ))}
        </div>
        {canBill && <details className="acct" style={{ marginTop: 10 }}><summary className="acct-sum"><b><LucideIcon name="package" size={16} /> New {label.toLowerCase()} plan</b></summary>
          <div className="acct-body"><form action={savePlan} className="form"><PlanFields acct={acct} /><div className="row full"><button className="btn sm pri">Create draft</button></div></form></div></details>}
      </section>
    ))}
    <section className="box sec" id="changes"><h2 style={{ marginTop: 0 }}>Scheduled price changes</h2>
      <div className="sc-scroll"><table className="sc-table"><thead><tr><th>Plan</th><th>New price</th><th>Effective</th><th>Who</th><th>Status</th><th></th></tr></thead><tbody>
        {changes.map((c) => <tr key={c.id}><td>{plans.find((p) => p.code === c.plan_code)?.name ?? c.plan_code}</td>
          <td className="small">{money(c.monthly_price)}/mo{c.annual_price !== null ? ` · ${money(c.annual_price)}/yr` : ""}{Number(c.pct) ? ` · ${c.pct}%` : ""}</td>
          <td>{day(c.effective_on)}</td><td className="small">{c.applies_to_existing ? "New and existing subscribers" : "New subscribers"}</td><td><span className="chip">{c.status}</span></td>
          <td>{c.status === "scheduled" && canBill && <form action={cancelPrice}><input type="hidden" name="id" value={c.id} /><button className="btn sm">Cancel</button></form>}</td></tr>)}
        {!changes.length && <tr><td colSpan={6} className="mut">None scheduled.</td></tr>}
      </tbody></table></div>
    </section>
  </>);
}
