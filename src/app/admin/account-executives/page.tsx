import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { AE_PERMISSIONS } from "@/lib/account-executive";
import { assignAeClient, saveAeStaff } from "./actions";
type Staff = { id: string; name: string; email: string; active: boolean; permissions: string[]; clients: string[] };
type Client = { id: string; name: string; email: string; category: string };
export default async function AccountExecutives({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (!featureOn("account_executives")) notFound();
  const s = await requireUser();
  const sp = await searchParams;
  const { data, error } = await s.supabase.rpc("ae_admin_directory");
  const d = data as { staff: Staff[]; clients: Client[] } | null;
  const staff = d?.staff.find(p => p.id === sp.staff);
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/account-executives" title="Account Executives">
    <div className="head"><div><h1>Account Executives</h1><p className="sub">Approve internal staff access and assign client accounts.</p></div><a className="btn" href="/admin/commissions">Sales commissions</a></div>
    <Flash msg={sp.msg} err={sp.err} />
    {error || !d ? <div className="empty">Only verified Super Admins can manage Account Executives.</div> : <>
      <section className="box sec"><form method="get" className="form">
        <label className="f">Approved internal staff<select name="staff" defaultValue={staff?.id ?? ""} required>
          <option value="">Choose staff</option>{d.staff.map(p => <option key={p.id} value={p.id}>{p.name} ({p.email}){p.id === s.user.id ? " · Myself" : ""}</option>)}
        </select></label><button className="btn">Open staff member</button>
      </form></section>
      {staff && <><section className="box sec"><h2>{staff.name}</h2><form action={saveAeStaff} className="form">
        <input type="hidden" name="staff" value={staff.id} />
        <label className="row full"><input type="checkbox" name="active" defaultChecked={staff.active} /> Enable Account Executive access</label>
        <fieldset className="full"><legend>Permissions</legend>{Object.entries(AE_PERMISSIONS).map(([key, label]) =>
          <label key={key} className="row"><input type="checkbox" name="permission" value={key} defaultChecked={staff.permissions.includes(key)} /> {label}</label>)}</fieldset>
        <p className="small mut full">Editing permissions require View assigned accounts. Saving requires a recent Super Admin sign-in.</p>
        <button className="btn pri">Save permissions</button>
      </form></section>
      <section className="box sec"><h2>Assigned client accounts</h2>
        {staff.clients.length ? staff.clients.map(id => { const c = d.clients.find(x => x.id === id); return <form key={id} action={assignAeClient} className="row">
          <input type="hidden" name="staff" value={staff.id} /><input type="hidden" name="client" value={id} /><input type="hidden" name="assigned" value="0" />
          <span>{c?.name ?? "Unavailable account"}</span><button className="btn sm">Remove</button>
        </form> }) : <p className="mut">No accounts assigned.</p>}
        <form action={assignAeClient} className="form">
          <input type="hidden" name="staff" value={staff.id} /><input type="hidden" name="assigned" value="1" />
          <label className="f">Client account<select name="client" required defaultValue=""><option value="">Choose account</option>
            {d.clients.filter(c => !staff.clients.includes(c.id)).map(c => <option key={c.id} value={c.id}>{c.name} · {c.category} · {c.email}</option>)}</select></label>
          <button className="btn">Assign account</button>
        </form>
      </section></>}
    </>}
  </Shell>;
}
