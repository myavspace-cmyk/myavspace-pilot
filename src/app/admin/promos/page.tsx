import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";
import { myAdmin } from "@/lib/admin";
import { CAT, day, money } from "@/lib/memberships";
import { promoStatus, savePromo } from "./actions";

// Promo codes: members enter them on Plans & Billing; admins can also apply them to one account or in bulk from Memberships.
type Promo = { id: string; code: string; description: string | null; kind: string; value: number; duration_months: number | null; trial_days: number;
  plan_codes: string[]; categories: string[]; starts_on: string | null; ends_on: string | null; max_redemptions: number | null; new_customers_only: boolean;
  status: string; used: number; recent: { name: string; at: string }[] | null };
type Plan = { code: string; name: string; acct: string; status: string };

const off = (p: Promo) => `${p.kind === "percent" ? `${Number(p.value)}% off` : `${money(p.value)} off`}${p.duration_months ? ` for ${p.duration_months} month${p.duration_months === 1 ? "" : "s"}` : " while subscribed"}${p.trial_days ? ` + ${p.trial_days} trial days` : ""}`;

function Fields({ p, plans }: { p?: Promo; plans: Plan[] }) {
  return <>
    {p && <input type="hidden" name="id" value={p.id} />}
    <label className="f">Code<input name="code" required defaultValue={p?.code} maxLength={32} pattern="[A-Za-z0-9_\-]{3,32}" style={{ textTransform: "uppercase" }} /></label>
    <label className="f">Description (internal)<input name="description" defaultValue={p?.description ?? ""} maxLength={200} /></label>
    <label className="f">Discount<select name="kind" defaultValue={p?.kind ?? "percent"}><option value="percent">Percent off</option><option value="amount">Amount off ($ per billing period)</option></select></label>
    <label className="f">Value<input name="value" type="number" min={0.01} step="0.01" required defaultValue={p?.value ?? ""} /></label>
    <label className="f">Lasts (months, blank = while subscribed)<input name="duration" type="number" min={1} max={120} defaultValue={p?.duration_months ?? ""} /></label>
    <label className="f">Extra free-trial days<input name="trial_days" type="number" min={0} max={365} defaultValue={p?.trial_days ?? 0} /></label>
    <label className="f">Starts<input name="starts_on" type="date" defaultValue={p?.starts_on ?? ""} /></label>
    <label className="f">Ends<input name="ends_on" type="date" defaultValue={p?.ends_on ?? ""} /></label>
    <label className="f">Total uses allowed (blank = unlimited)<input name="max" type="number" min={1} defaultValue={p?.max_redemptions ?? ""} /></label>
    <label className="f row small" style={{ gap: 6 }}><input type="checkbox" name="new_only" value="1" defaultChecked={p?.new_customers_only} style={{ width: "auto" }} /> New members only</label>
    <fieldset className="sc-perms full"><legend className="small">Plans (none ticked = any plan)</legend>
      {plans.map((x) => <label key={x.code} className="small"><input type="checkbox" name="plans" value={x.code} defaultChecked={p?.plan_codes.includes(x.code)} /> {x.name} ({x.acct === "free" ? "freelancer" : x.acct})</label>)}</fieldset>
    <fieldset className="sc-perms full"><legend className="small">Account types (none ticked = any)</legend>
      {Object.entries(CAT).map(([k, l]) => <label key={k} className="small"><input type="checkbox" name="cats" value={k} defaultChecked={p?.categories.includes(k)} /> {l}</label>)}</fieldset>
  </>;
}

export default async function Promos({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const adm = await myAdmin();
  const canBill = !!adm?.permissions.includes("billing");
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/promos" title="Promo codes">
      <div className="head"><div><h1>Promo codes</h1><p className="sub">Discounts members enter on Plans &amp; Billing, or that you apply from Memberships. Billing is off, so discounts are recorded only.</p></div>
        <a className="btn sm" href="/admin/memberships">Memberships</a></div>
      <Flash msg={sp.msg} err={sp.err} />{c}
    </Shell>);
  const [{ data, error }, { data: planData }] = await Promise.all([s.supabase.rpc("admin_promos"), s.supabase.rpc("plan_catalog")]);
  if (error) return shell(<div className="empty">Your admin role doesn&apos;t include promo codes.</div>);
  const promos = (data ?? []) as Promo[];
  const plans = ((planData ?? []) as Plan[]).filter((p) => p.status !== "draft");
  return shell(<>
    {canBill && <details className="acct box sec"><summary className="acct-sum"><b><LucideIcon name="package" size={16} /> New promo code</b></summary>
      <div className="acct-body"><form action={savePromo} className="form"><Fields plans={plans} /><div className="row full"><button className="btn sm pri" data-testid="promo-create">Create code</button></div></form></div></details>}
    <section className="box sec">
      {!promos.length ? <div className="empty">No promo codes yet.</div> : promos.map((p) => (
        <details key={p.id} className="acct" data-testid="promo-row">
          <summary className="acct-sum">
            <span className="acct-who"><b><code>{p.code}</code></b><span className="small mut" style={{ display: "block" }}>{off(p)}{p.description ? ` · ${p.description}` : ""}</span></span>
            <span className="acct-chips"><span className={`chip ${p.status === "active" ? "green" : p.status === "paused" ? "amber" : ""}`}>{p.status}</span>
              {p.new_customers_only && <span className="chip">New members</span>}{p.ends_on && <span className="chip">Ends {day(p.ends_on)}</span>}</span>
            <span className="small mut acct-date">Used {p.used}{p.max_redemptions ? ` of ${p.max_redemptions}` : ""}</span>
          </summary>
          <div className="acct-body">
            {p.recent?.length ? <p className="small">Recent: {p.recent.map((r) => `${r.name} (${day(r.at)})`).join(", ")}</p> : null}
            {canBill && <>
              {p.used > 0 && <p className="small mut">Used codes keep their discount; you can still change dates, limits and who it&apos;s for.</p>}
              <form action={savePromo} className="form"><Fields p={p} plans={plans} /><div className="row full"><button className="btn sm pri">Save</button></div></form>
              <div className="row" style={{ gap: 8, marginTop: 10 }}>
                {p.status !== "active" && <form action={promoStatus}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="status" value="active" /><button className="btn sm">Make live</button></form>}
                {p.status === "active" && <form action={promoStatus}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="status" value="paused" /><button className="btn sm">Pause</button></form>}
                {p.status !== "archived" && <form action={promoStatus}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="status" value="archived" /><button className="btn sm">Archive</button></form>}
              </div>
            </>}
          </div>
        </details>
      ))}
    </section>
  </>);
}
