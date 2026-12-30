import { agentSettings, boundedText, equalSecret, hash, jsonError, noStore, scopedClient, seal, unseal, type AgentToken } from "@/lib/agent-server";
import { AGENT_SCOPE, ACTION_SCOPE, PKCE_VERIFIER } from "@/lib/agent-oauth-policy";
import { featureOn } from "@/lib/flags";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Code = AgentToken & { redirect: string; challenge: string; sessionExp: number };
export async function POST(req: Request) {
  const c = agentSettings();
  if (!c) return jsonError("temporarily_unavailable", 503);
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/x-www-form-urlencoded")
    return jsonError("invalid_request", 400);
  const body = await boundedText(req, 20000);
  if (!body) return jsonError("invalid_request", 400);
  const p = new URLSearchParams(body), keys = ["grant_type","client_id","redirect_uri","resource","code","code_verifier"];
  if (keys.some(k => p.getAll(k).length !== 1) || p.has("client_secret") || req.headers.has("authorization")
    || p.get("grant_type") !== "authorization_code" || p.get("client_id") !== c.clientId
    || p.get("redirect_uri") !== c.redirectUri || p.get("resource") !== c.resource
    || !PKCE_VERIFIER.test(p.get("code_verifier") ?? "")) return jsonError("invalid_request", 400);
  const code = p.get("code") ?? "", v = unseal<Code>(code,c.key,"authorization-code");
  const now = Math.floor(Date.now()/1000);
  if (!v || typeof v.jwt !== "string" || typeof v.grant !== "string" || !Number.isSafeInteger(v.exp)
    || !Number.isSafeInteger(v.sessionExp) || v.exp <= now || v.sessionExp <= now + 10
    || v.client !== c.clientId || v.redirect !== c.redirectUri || v.resource !== c.resource
    || typeof v.challenge !== "string" || !equalSecret(v.challenge,hash(p.get("code_verifier")!)))
    return jsonError("invalid_grant", 400);
  const scopes = v.scopes ?? [AGENT_SCOPE];
  if (!Array.isArray(scopes) || scopes[0] !== AGENT_SCOPE || scopes.length > 2 ||
    (scopes.length === 2 && (scopes[1] !== ACTION_SCOPE || !featureOn("external_agent_actions"))))
    return jsonError("invalid_grant", 400);
  const sb = scopedClient(v.jwt);
  const { data: { user }, error } = await sb.auth.getUser(v.jwt);
  if (error || !user) return jsonError("invalid_grant", 400);
  const used = await sb.rpc("agent_grant_consume", { p_id: v.grant, p_code_hash: hash(code), p_client: c.clientId });
  if (used.error || used.data !== true) return jsonError("invalid_grant", 400);
  const exp = Math.min(v.sessionExp - 10, now + 2700);
  const access_token = seal({ jwt: v.jwt, grant: v.grant, client: c.clientId, resource: c.resource, scopes, exp }, c.key, "access-token");
  return Response.json({ access_token, token_type: "Bearer", expires_in: exp - now, scope: scopes.join(" ") }, { headers: noStore });
}
