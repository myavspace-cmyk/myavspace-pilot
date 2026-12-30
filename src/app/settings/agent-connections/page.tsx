import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { agentSettings, eligible } from "@/lib/agent-server";
import { featureOn } from "@/lib/flags";
import { revokeAgentConnection } from "./actions";
export const dynamic = "force-dynamic";
type Grant = { id: string; client_id: string; created_at: string; expires_at: string; revoked_at: string | null };
export default async function AgentConnections({ searchParams }: { searchParams: Promise<Record<string,string | undefined>> }) {
  const sp = await searchParams, s = await requireUser();
  const enabled = !!agentSettings(), paid = enabled && await eligible(s.supabase);
  const list = featureOn("external_agent_connections")
    ? await s.supabase.from("agent_connection_grants").select("id,client_id,created_at,expires_at,revoked_at")
      .eq("user_id",s.user.id).order("created_at",{ ascending: false }).limit(20)
    : { data: [], error: null };
  const grants = (list.data ?? []) as Grant[];
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer}
    fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/settings" title="External AI connections">
    <div className="head"><div><h1>External AI connections</h1><p className="sub">Bring your own AI assistant to MyAVSpace.</p></div></div>
    <Flash msg={sp.msg} err={sp.err} />
    <section className="box sec"><h2>Paid plan feature</h2>
      {!enabled ? <p>External connections are coming soon.</p> : !paid ?
        <p>An active paid plan is required. <a className="btn" href="/plans">View plans</a></p> :
        <><p>Add MyAVSpace as a custom MCP connection in your compatible AI assistant. Use this server URL.</p>
          <p><code style={{ overflowWrap: "anywhere" }}>{agentSettings()!.resource}</code></p>
          <p>Sign in and approve read access when prompted. Your agent can check your schedule and permitted quote statuses.</p></>}
      <p className="small mut">Connections receive the data you request. If action access is enabled, you can authorize supported changes during connection setup. Financial commitments and team access changes require in-app review.</p>
      <a className="btn" href="/settings/agent-connections/actions">View agent activity and approvals</a>
    </section>
    {list.error && <p>Connection history is temporarily unavailable.</p>}
    {grants.length > 0 && <section className="box sec"><h2>Connections</h2>{grants.map(g =>
      <div key={g.id} className="hrow"><div><b>{g.client_id}</b><div className="small mut">
        {g.revoked_at ? "Disconnected" : new Date(g.expires_at).getTime() <= Date.now() ? "Expired" : "Active"}</div></div>
        {!g.revoked_at && new Date(g.expires_at).getTime() > Date.now() &&
          <form action={revokeAgentConnection}><input type="hidden" name="id" value={g.id} /><button className="btn">Disconnect</button></form>}
      </div>)}</section>}
  </Shell>;
}
