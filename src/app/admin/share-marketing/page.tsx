import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";
import { SHARE_LABELS, type ShareReport } from "@/lib/share-marketing";
import { saveShareTemplate } from "./actions";

export const dynamic = "force-dynamic";
export default async function ShareMarketing({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser();
  const sp = await searchParams;
  const { data, error } = await s.supabase.rpc("share_admin_report");
  if (error) adminRedirectFor(error, "/admin/share-marketing");
  const rows = Array.isArray(data) ? data as ShareReport[] : [];
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/share-marketing" title="Share Marketing">
    <div className="head"><div><h1>Share Marketing</h1><p className="sub">Manage dashboard sharing messages and review results by workstation.</p></div></div>
    <Flash msg={sp.msg} err={sp.err} />
    {error ? <p className="empty">Share Marketing is unavailable for this account or the database update is pending.</p> : <>
      <p className="small mut">Sharing actions include copied links and opened composers. Visits and signups are attributed when a tracked link is used.</p>
      {rows.map(r => <section className="box sec" key={r.workstation}>
        <h2>{SHARE_LABELS[r.workstation] ?? r.workstation}</h2>
        <p className="small mut">{r.links} personal links · {r.actions} sharing actions · {r.visits} visits · {r.signups} signups</p>
        <form action={saveShareTemplate} className="form">
          <input type="hidden" name="workstation" value={r.workstation}/><input type="hidden" name="version" value={r.version}/>
          <label className="f">Message<textarea name="body" defaultValue={r.body} maxLength={1200} required rows={4}/></label>
          <p className="small mut">Use {"{link}"} to position the personal link, or it will be added at the end.</p>
          <label><input type="checkbox" name="enabled" value="1" defaultChecked={r.enabled} style={{ width: "auto" }}/> Allow sharing</label>
          <button className="btn pri">Save template</button>
        </form>
      </section>)}
    </>}
  </Shell>;
}
