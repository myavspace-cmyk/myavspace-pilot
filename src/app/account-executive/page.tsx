import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { ONBOARDING } from "@/lib/account-executive";
import { updateAeAccount } from "./actions";
type Account = { id: string; name: string; category: string; notes: string | null; follow_up: string | null; onboarding: string | null };
function Edit({ id, field, children, label }: { id: string; field: string; children: React.ReactNode; label: string }) {
  return <form action={updateAeAccount} className="form sec"><input type="hidden" name="client" value={id} />
    <input type="hidden" name="field" value={field} />{children}<button className="btn sm">{label}</button></form>;
}
export default async function AccountExecutive({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (!featureOn("account_executives")) notFound();
  const s = await requireUser(); const sp = await searchParams;
  const { data, error } = await s.supabase.rpc("ae_my_accounts");
  const d = data as { permissions: string[]; accounts: Account[] } | null;
  const can = (p: string) => !!d?.permissions.includes(p);
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/account-executive" title="Account Executive">
    <div className="head"><div><h1>Account Executive</h1><p className="sub">Your assigned client accounts.</p></div><a className="btn pri" href="/account-executive/sales">Sales workspace</a></div>
    <Flash msg={sp.msg} err={sp.err} />
    {error || !d ? <div className="empty">Account Executive access is not available.</div> :
      !d.accounts.length ? <div className="empty">No client accounts have been assigned.</div> :
      d.accounts.map(a => <section className="box sec" key={a.id}><h2>{a.name}</h2><p className="mut">{a.category}</p>
        {can("notes") && <Edit id={a.id} field="notes" label="Save notes"><label className="f">Notes<textarea name="value" maxLength={4000} defaultValue={a.notes ?? ""} /></label></Edit>}
        {can("followups") && <Edit id={a.id} field="followups" label="Save follow-up"><label className="f">Follow-up date<input type="date" name="value" defaultValue={a.follow_up ?? ""} /></label></Edit>}
        {can("onboarding") && <Edit id={a.id} field="onboarding" label="Save progress"><label className="f">Onboarding<select name="value" defaultValue={a.onboarding ?? "not_started"}>
          {Object.entries(ONBOARDING).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></Edit>}
      </section>)}
  </Shell>;
}
