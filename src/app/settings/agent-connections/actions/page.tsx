import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { featureOn } from "@/lib/flags";
import { eligible } from "@/lib/agent-server";
import { decideAgentAction } from "./actions";
export const dynamic = "force-dynamic";
type Entry = { id: string; action: string; payload: Record<string,unknown>; status: string; created_at: string; expires_at: string };
export default async function AgentActions({ searchParams }: { searchParams: Promise<Record<string,string | undefined>> }) {
  const sp = await searchParams, s = await requireUser();
  const enabled = featureOn("external_agent_actions") && featureOn("external_agent_connections");
  const allowed = enabled && await eligible(s.supabase);
  const r = allowed ? await s.supabase.from("agent_action_log").select("id,action,payload,status,created_at,expires_at")
    .eq("user_id",s.user.id).order("created_at",{ ascending: false }).limit(50) : { data: [], error: null };
  const entries = (r.data ?? []) as Entry[];
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer}
    fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/settings" title="External agent activity">
    <div className="head"><div><h1>External agent activity</h1><p className="sub">Review requests and track actions taken through your connections.</p></div></div>
    <Flash msg={sp.msg} err={sp.err} />
    {!allowed && <p>External action access is unavailable for this account.</p>}
    {r.error && <p>Activity could not be loaded. Refresh to try again.</p>}
    {allowed && !r.error && !entries.length && <p>No agent actions yet.</p>}
    {entries.map(e => <section className="box sec" key={e.id}>
      <h2>{e.action.replaceAll("_"," ")}</h2>
      <p className="small mut">{e.status} · {new Date(e.created_at).toLocaleString()}</p>
      <dl>{Object.entries(e.payload).map(([k,v]) => <div key={k}><dt><b>{k.replaceAll("_"," ")}</b></dt>
        <dd style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd></div>)}</dl>
      {e.status === "pending" && new Date(e.expires_at).getTime() > Date.now() && <form action={decideAgentAction}>
        <input type="hidden" name="id" value={e.id} />
        <button className="btn pri" name="decision" value="approve">Approve this action</button>{" "}
        <button className="btn" name="decision" value="reject">Reject</button>
      </form>}
      {e.status === "pending" && new Date(e.expires_at).getTime() <= Date.now() && <p>Request expired.</p>}
      {(e.status === "running" || e.status === "review") && <p>Check the original page before trying again. This request will not be repeated automatically.</p>}
    </section>)}
    <a className="btn" href="/settings/agent-connections">Manage connections</a>
  </Shell>;
}
