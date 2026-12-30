import { agentSettings, noStore } from "@/lib/agent-server";
import { featureOn } from "@/lib/flags";
import { AGENT_SCOPE, ACTION_SCOPE } from "@/lib/agent-oauth-policy";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  const c = agentSettings();
  if (!c) return new Response(null, { status: 404 });
  return Response.json({ issuer: c.origin, authorization_endpoint: c.origin + "/agent/authorize",
    token_endpoint: c.origin + "/api/agent/token", authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: true, token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"], response_types_supported: ["code"],
    grant_types_supported: ["authorization_code"], scopes_supported: featureOn("external_agent_actions") ? [AGENT_SCOPE, ACTION_SCOPE] : [AGENT_SCOPE] }, { headers: noStore });
}
