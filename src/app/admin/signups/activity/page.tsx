import Shell from "@/app/Shell";
import { requireUser } from "@/lib/session";

type Act = { registered: string | null; last_sign_in: string | null; activity: { at: string; action: string; detail: string | null }[];
  admin: { at: string; by: string | null; action: string; reason: string | null }[] };
const at = (iso: string | null) => iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) : "—";

// One account's activity and the admin actions taken on it.
export default async function Activity({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const user = sp.user ?? "";
  const [{ data, error }, { data: prof }] = await Promise.all([
    s.supabase.rpc("admin_account_activity", { p_user: user }),
    s.supabase.from("profiles").select("full_name, email").eq("id", user).maybeSingle(),
  ]);
  const a = data as Act | null;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/signups" title="Account activity">
      <div className="head"><div><h1>{prof?.full_name ?? "Account activity"}</h1><p className="sub">{prof?.email ?? ""}</p></div>
        <a className="btn sm" href={`/admin/signups#a-${user}`}>Back to Sign-ups</a></div>
      {error || !a ? <div className="empty">Not available to your admin role.</div> : <>
        <section className="box sec"><p style={{ margin: 0 }}>Registered {at(a.registered)} · Last sign-in {at(a.last_sign_in)}</p></section>
        <section className="box sec"><h2 style={{ marginTop: 0 }}>Recent activity</h2>
          <div className="sc-scroll"><table className="sc-table"><thead><tr><th>When</th><th>Action</th><th>Details</th></tr></thead><tbody>
            {a.activity.map((x, i) => <tr key={i}><td>{at(x.at)}</td><td>{x.action}</td><td className="small">{x.detail ?? ""}</td></tr>)}
            {!a.activity.length && <tr><td colSpan={3} className="mut">No recorded activity yet.</td></tr>}
          </tbody></table></div></section>
        <section className="box sec"><h2 style={{ marginTop: 0 }}>Admin actions on this account</h2>
          <div className="sc-scroll"><table className="sc-table"><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Reason</th></tr></thead><tbody>
            {a.admin.map((x, i) => <tr key={i}><td>{at(x.at)}</td><td className="small">{x.by ?? "system"}</td><td><code>{x.action}</code></td><td className="small">{x.reason ?? ""}</td></tr>)}
            {!a.admin.length && <tr><td colSpan={4} className="mut">None.</td></tr>}
          </tbody></table></div></section>
      </>}
    </Shell>
  );
}
