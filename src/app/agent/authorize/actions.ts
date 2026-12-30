"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { featureOn } from "@/lib/flags";
import { createClient } from "@/lib/supabase/server";
import { agentSettings, eligible, hash, seal } from "@/lib/agent-server";
import { AGENT_SCOPE, ACTION_SCOPE, authorizationParams, callbackUrl } from "@/lib/agent-oauth-policy";

export async function decideAgentConnection(form: FormData) {
  const c = agentSettings();
  if (!c) redirect("/settings/agent-connections?err=Connections%20are%20unavailable");
  const p = new URLSearchParams();
  for (const k of ["response_type","client_id","redirect_uri","resource","state","code_challenge","code_challenge_method","scope"]) {
    const v = form.getAll(k);
    if (v.length !== 1 || typeof v[0] !== "string") redirect("/settings/agent-connections?err=Invalid%20request");
    p.set(k, v[0]);
  }
  const a = authorizationParams(p, c);
  if (!a) redirect("/settings/agent-connections?err=Invalid%20request");
  if (a.scopes.includes(ACTION_SCOPE) && !featureOn("external_agent_actions")) redirect(callbackUrl(c, a.state, { error: "access_denied" }));
  if (form.get("decision") !== "allow") redirect(callbackUrl(c, a.state, { error: "access_denied" }));
  const sb = await createClient();
  const { data: { user }, error } = await sb.auth.getUser();
  if (error || !user || !(await eligible(sb))) redirect(callbackUrl(c, a.state, { error: "access_denied" }));
  const { data: { session } } = await sb.auth.getSession();
  if (!session?.access_token || !session.expires_at || session.expires_at <= Date.now()/1000 + 30)
    redirect(callbackUrl(c, a.state, { error: "access_denied" }));
  const scopes = a.scopes.includes(ACTION_SCOPE) && form.get("allow_actions") === "1" ? a.scopes : [AGENT_SCOPE];
  const grant = randomUUID();
  const code = seal({ jwt: session.access_token, grant, client: c.clientId, resource: c.resource,
    redirect: c.redirectUri, scopes, challenge: a.code_challenge, exp: Math.floor(Date.now()/1000) + 120,
    sessionExp: session.expires_at }, c.key, "authorization-code");
  const r = await sb.rpc("agent_grant_create", { p_id: grant, p_client: c.clientId, p_code_hash: hash(code) });
  if (r.error || r.data !== true) redirect(callbackUrl(c, a.state, { error: "access_denied" }));
  redirect(callbackUrl(c, a.state, { code }));
}
