import { agentSettings, authenticateAgent, jsonError, noStore, unseal, boundedText, type AgentToken } from "@/lib/agent-server";
import { accountLookup } from "@/lib/ai-account-lookups";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const tools = [
  { name: "get_my_schedule", description: "Read your own MyAVSpace calls and offers for a time period.",
    inputSchema: { type: "object", properties: { period: { type: "string", enum: ["today","tomorrow","this week","next week","this month"] } }, required: ["period"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false } },
  { name: "get_my_quote_statuses", description: "Read recent quote request statuses for your authorized company workspace.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false } },
];
const rpcError = (id: unknown, code: number, message: string) =>
  Response.json({ jsonrpc: "2.0", id, error: { code, message } }, { headers: noStore });
const result = (id: unknown, value: unknown) => Response.json({ jsonrpc: "2.0", id, result: value }, { headers: noStore });
function challenge(c: NonNullable<ReturnType<typeof agentSettings>>) {
  return Response.json({ error: "unauthorized" }, { status: 401, headers: { ...noStore,
    "WWW-Authenticate": 'Bearer resource_metadata="' + c.origin + '/.well-known/oauth-protected-resource", scope="myavspace:read"' } });
}
export async function GET() { return new Response(null, { status: 405, headers: { Allow: "POST" } }); }
export async function POST(req: Request) {
  const c = agentSettings();
  if (!c) return jsonError("not_found", 404);
  const origin = req.headers.get("origin");
  if (origin && origin !== c.origin && origin !== new URL(c.clientId).origin) return jsonError("forbidden", 403);
  const bearer = /^Bearer ([A-Za-z0-9_-]+)$/.exec(req.headers.get("authorization") ?? "");
  const token = bearer && unseal<AgentToken>(bearer[1],c.key,"access-token");
  const auth = await authenticateAgent(token || null,c);
  if (!auth || !token) return challenge(c);
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return jsonError("invalid_request", 415);
  const body = await boundedText(req,8192);
  let msg: { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: Record<string,unknown> };
  try { msg = JSON.parse(body ?? ""); } catch { return rpcError(null,-32700,"Parse error"); }
  if (!msg || Array.isArray(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return rpcError(null,-32600,"Invalid request");
  const id = msg.id;
  if (id === undefined) return new Response(null, { status: 202, headers: noStore });
  if (typeof id !== "string" && typeof id !== "number") return rpcError(null,-32600,"Invalid request");
  if (msg.method === "initialize") {
    const version = msg.params?.protocolVersion;
    const protocolVersion = version === "2025-03-26" ? version : "2025-06-18";
    return result(id,{ protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "MyAVSpace", version: "1.0.0" } });
  }
  if (msg.method === "ping") return result(id,{});
  if (msg.method === "tools/list") return result(id,{ tools });
  if (msg.method !== "tools/call") return rpcError(id,-32601,"Method not found");
  const name = msg.params?.name, args = msg.params?.arguments ?? {};
  if (!args || typeof args !== "object" || Array.isArray(args)) return rpcError(id,-32602,"Invalid arguments");
  const a = args as Record<string,unknown>;
  let query: string;
  if (name === "get_my_schedule" && Object.keys(a).length === 1 && typeof a.period === "string"
    && ["today","tomorrow","this week","next week","this month"].includes(a.period)) query = "Show my schedule " + a.period;
  else if (name === "get_my_quote_statuses" && Object.keys(a).length === 0) query = "Show my quotes";
  else return rpcError(id,-32602,"Unknown tool or invalid arguments");
  const limit = await auth.sb.rpc("agent_grant_take", { p_id: token.grant });
  if (limit.error || limit.data !== true) return result(id,{ isError: true, content: [{ type: "text", text: "Connection limit reached. Try again later." }] });
  const r = await accountLookup(auth.sb,auth.user.id,query,true);
  return result(id,{ content: [{ type: "text", text: r.handled ? r.answer : "Information unavailable." }] });
}
