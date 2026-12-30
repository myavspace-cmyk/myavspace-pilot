import { createClient } from "@/lib/supabase/server";
import { agentSettings, eligible } from "@/lib/agent-server";
import { AGENT_SCOPE, authorizationParams } from "@/lib/agent-oauth-policy";
import { decideAgentConnection } from "./actions";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = { referrer: "no-referrer" as const };

export default async function Authorize({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const c = agentSettings(), raw = await searchParams, p = new URLSearchParams();
  for (const [k,v] of Object.entries(raw)) if (typeof v === "string") p.set(k,v); else if (v) for (const x of v) p.append(k,x);
  const a = c && authorizationParams(p,c);
  if (!c || !a) return <main className="box sec"><h1>Connection unavailable</h1><p>This connection request is invalid or has not been enabled.</p></main>;
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return <main className="box sec"><h1>Connect your AI agent</h1>
    <p>Sign in to MyAVSpace in a new tab, then return here and refresh this page.</p>
    <a className="btn pri" href="/login" target="_blank" rel="noreferrer">Sign in to MyAVSpace</a></main>;
  if (!(await eligible(sb))) return <main className="box sec"><h1>Paid plan required</h1>
    <p>External AI connections are available with an active paid plan.</p><a className="btn" href="/plans" target="_blank" rel="noreferrer">View plans</a></main>;
  const fields = { response_type: "code", client_id: a.client_id, redirect_uri: a.redirect_uri,
    resource: a.resource, state: a.state, code_challenge: a.code_challenge, code_challenge_method: "S256", scope: AGENT_SCOPE };
  return <main className="box sec"><h1>Connect your AI agent</h1>
    <p>Client identifier: <b>{c.clientId}</b></p>
    <p>This connection can read your schedule and permitted quote statuses. It cannot change bookings, send messages or make payments.</p>
    <p>The external assistant will receive the information you request. You can revoke access in Settings.</p>
    <form action={decideAgentConnection}>
      {Object.entries(fields).map(([k,v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <button className="btn pri" name="decision" value="allow">Allow read access</button>{" "}
      <button className="btn" name="decision" value="deny">Deny</button>
    </form>
  </main>;
}
