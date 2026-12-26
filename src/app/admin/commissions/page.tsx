import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { money } from "@/lib/sales";
import { salesAction } from "@/app/account-executive/sales-actions";

type Ledger = { bps: number; accounts: { id: string; name: string; owner: string }[];
  staff: { id: string; name: string }[]; won: { id: string; name: string; deal: string; owner: string;
    amount: number; bps: number; commission: number; reason: string | null }[] };
function Op({ op, id, org }: { op: string; id?: string; org?: string }) {
  return <><input type="hidden" name="op" value={op} />{id && <input type="hidden" name="id" value={id} />}
    {org && <input type="hidden" name="org" value={org} />}</>;
}
export default async function Commissions({ searchParams }: { searchParams: Promise<Record<string,string | undefined>> }) {
  if (!featureOn("account_executives")) notFound();
  const s = await requireUser(); const sp = await searchParams;
  const { data, error } = await s.supabase.rpc("sales_admin_commissions");
  const d = data as Ledger | null;
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer}
    active="/admin/commissions" title="Sales commissions">
    <div className="head"><div><h1>Sales commissions</h1><p className="sub">Super Admin controls for Account Executive commissions.</p></div></div>
    <Flash msg={sp.msg} err={sp.err} />
    {error || !d ? <div className="empty">Only verified Super Admins can manage commissions. The sales migration must be applied first.</div> : <>
      <section className="box sec"><h2>Default commission</h2>
        <p>Applies to future closed-won opportunities. Existing commissions retain their recorded rate.</p>
        <form action={salesAction} className="form"><Op op="rate" />
          <label className="f">Percentage<input type="number" name="rate" min="0" max="100" step="0.01" required defaultValue={d.bps / 100} /></label>
          <div className="row full"><button className="btn pri">Save default rate</button></div>
        </form></section>
      <section className="box sec"><h2>Closed-won commissions</h2>
        <p className="small mut">Calculated on booked opportunity value. Adjustments require a reason and are recorded in the audit log. No payouts are issued here.</p>
        {d.won.map(w => <details className="acct" key={w.id}><summary className="acct-sum"><b>{w.name} · {w.deal}</b>
          <span>{w.owner} · {money(w.commission)} ({w.bps / 100}%)</span></summary>
          <div className="acct-body"><p>Booked value {money(w.amount)}</p>{w.reason && <p>Last adjustment: {w.reason}</p>}
            <form action={salesAction} className="form"><Op op="adjust" id={w.id} />
              <label className="f">Commission percentage<input type="number" name="rate" min="0" max="100" step="0.01" required defaultValue={w.bps / 100} /></label>
              <label className="f full">Reason<input name="reason" minLength={3} maxLength={500} required /></label>
              <div className="row full"><button className="btn pri">Adjust commission</button></div>
            </form></div></details>)}
        {!d.won.length && <p className="mut">No closed-won opportunities yet.</p>}
      </section>
      <section className="box sec"><h2>Company ownership</h2>
        {d.accounts.map(a => <details className="acct" key={a.id}><summary className="acct-sum"><b>{a.name}</b><span>{a.owner}</span></summary>
          <div className="acct-body"><form action={salesAction} className="form"><Op op="transfer" org={a.id} />
            <label className="f">New owner<select name="owner" required defaultValue=""><option value="">Choose Account Executive</option>
              {d.staff.map(s => <option value={s.id} key={s.id}>{s.name}</option>)}</select></label>
            <label className="f full">Reason<input name="reason" minLength={3} maxLength={500} required /></label>
            <div className="row full"><button className="btn">Transfer company</button></div>
          </form></div></details>)}
        {!d.accounts.length && <p className="mut">No companies have been selected.</p>}
      </section>
    </>}
  </Shell>;
}
