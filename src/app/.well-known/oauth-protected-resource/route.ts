import { agentSettings, noStore } from "@/lib/agent-server";
import { featureOn } from "@/lib/flags";
import { AGENT_SCOPE, ACTION_SCOPE } from "@/lib/agent-oauth-policy";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  const c = agentSettings();
  if (!c) return new Response(null, { status: 404 });
  return Response.json({ resource: c.resource, authorization_servers: [c.origin],
    scopes_supported: featureOn("external_agent_actions") ? [AGENT_SCOPE, ACTION_SCOPE] : [AGENT_SCOPE], bearer_methods_supported: ["header"] }, { headers: noStore });
}
