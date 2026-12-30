import { agentSettings, authenticateAgent, jsonError, noStore, unseal, boundedText, hash, type AgentToken } from "@/lib/agent-server";
import { accountLookup } from "@/lib/ai-account-lookups";
import { ACTION_SCOPE } from "@/lib/agent-oauth-policy";
import { actionCatalog, ACTIONS, parseAction } from "@/lib/agent-action-catalog";
import { actionContext, isRecordType, RECORD_TYPES } from "@/lib/agent-action-context";
import { runAgentAction } from "@/lib/agent-action-runner";
import { featureOn } from "@/lib/flags";
import { revalidatePath } from "next/cache";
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
const actionTools = [
  { name: "list_myavspace_records", description: "Find authorized record IDs for supported actions. Results are limited to 50.", inputSchema: { type: "object", properties: { type: { type: "string", enum: [...RECORD_TYPES] } }, required: ["type"], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: "list_myavspace_actions", description: "List supported actions, argument types, and which require in-app review.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: "execute_myavspace_action", description: "Request a supported action using standing consent. Routine actions execute immediately; financial and access changes require in-app review. Use the same request_id when retrying.",
    inputSchema: { type: "object", properties: { request_id: { type: "string", description: "Unique UUID for this request" },
      action: { type: "string", enum: Object.keys(ACTIONS) }, arguments: { type: "object", additionalProperties: true } },
      required: ["request_id","action","arguments"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true } },
  { name: "get_myavspace_action_status", description: "Check the status of a request from this connection.",
    inputSchema: { type: "object", properties: { request_id: { type: "string" } }, required: ["request_id"], additionalProperties: false },
    annotations: { readOnlyHint: true } },
];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rpcError = (id: unknown, code: number, message: string) =>
  Response.json({ jsonrpc: "2.0", id, error: { code, message } }, { headers: noStore });
const result = (id: unknown, value: unknown) => Response.json({ jsonrpc: "2.0", id, result: value }, { headers: noStore });
const content = (value: unknown, isError = false) => ({ isError, content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }] });
function challenge(c: NonNullable<ReturnType<typeof agentSettings>>) {
  return Response.json({ error: "unauthorized" }, { status: 401, headers: { ...noStore,
    "WWW-Authenticate": 'Bearer resource_metadata="' + c.origin + '/.well-known/oauth-protected-resource", scope="myavspace:read"' } });
}
export async function GET() { return new Response(null, { status: 405, headers: { Allow: "POST" } }); }
export async function POST(req: Request) {
  const c = agentSettings();
  if (!c) return jsonError("not_found",404);
  const origin = req.headers.get("origin");
  if (origin && origin !== c.origin && origin !== new URL(c.clientId).origin) return jsonError("forbidden",403);
  const bearer = /^Bearer ([A-Za-z0-9_-]+)$/.exec(req.headers.get("authorization") ?? "");
  const token = bearer && unseal<AgentToken>(bearer[1],c.key,"access-token");
  const auth = await authenticateAgent(token || null,c);
  if (!auth || !token) return challenge(c);
  const actions = featureOn("external_agent_actions") && Array.isArray(token.scopes) && token.scopes.includes(ACTION_SCOPE);
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return jsonError("invalid_request",415);
  const body = await boundedText(req,18000);
  let msg: { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: Record<string,unknown> };
  try { msg = JSON.parse(body ?? ""); } catch { return rpcError(null,-32700,"Parse error"); }
  if (!msg || Array.isArray(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return rpcError(null,-32600,"Invalid request");
  const id = msg.id;
  if (id === undefined) return new Response(null,{ status: 202, headers: noStore });
  if (typeof id !== "string" && typeof id !== "number") return rpcError(null,-32600,"Invalid request");
  if (msg.method === "initialize") {
    const version = msg.params?.protocolVersion;
    return result(id,{ protocolVersion: version === "2025-03-26" ? version : "2025-06-18",
      capabilities: { tools: {} }, serverInfo: { name: "MyAVSpace", version: "1.1.0" } });
  }
  if (msg.method === "ping") return result(id,{});
  if (msg.method === "tools/list") return result(id,{ tools: actions ? [...tools,...actionTools] : tools });
  if (msg.method !== "tools/call") return rpcError(id,-32601,"Method not found");
  const name = msg.params?.name, args = msg.params?.arguments ?? {};
  if (!args || typeof args !== "object" || Array.isArray(args)) return rpcError(id,-32602,"Invalid arguments");
  const a = args as Record<string,unknown>;
  const limit = await auth.sb.rpc("agent_grant_take",{ p_id: token.grant });
  if (limit.error || limit.data !== true) return result(id,content("Connection limit reached. Try again later.",true));
  if (actions && name === "list_myavspace_records" && Object.keys(a).length === 1 && isRecordType(a.type)) {
    const rows = await actionContext(auth.sb,auth.user.id,a.type);
    return result(id,rows ? content(rows) : content("Records unavailable.",true));
  }
  if (actions && name === "list_myavspace_actions" && Object.keys(a).length === 0) return result(id,content(actionCatalog()));
  if (actions && name === "get_myavspace_action_status" && Object.keys(a).length === 1 && typeof a.request_id === "string" && uuid.test(a.request_id)) {
    const r = await auth.sb.from("agent_action_log").select("id,action,status")
      .eq("grant_id",token.grant).eq("request_id",a.request_id).maybeSingle();
    return result(id,r.error || !r.data ? content("Request not found.",true) : content(r.data));
  }
  if (actions && name === "execute_myavspace_action") {
    if (Object.keys(a).some(k => !["request_id","action","arguments"].includes(k))
      || typeof a.request_id !== "string" || !uuid.test(a.request_id)) return rpcError(id,-32602,"Invalid request ID");
    const parsed = parseAction(a.action,a.arguments);
    if (!parsed) return rpcError(id,-32602,"Unsupported action or invalid arguments");
    const start = await auth.sb.rpc("agent_action_start",{ p_grant: token.grant, p_request: a.request_id,
      p_action: parsed.action, p_payload: a.arguments, p_hash: hash(parsed.action + "\n" + JSON.stringify(parsed.args)), p_review: parsed.review });
    const row = start.data as { id: string; status: string; created: boolean } | null;
    if (start.error || !row) return result(id,content("Request denied, rate limited, or request ID reused with different details.",true));
    if (!row.created || parsed.review) return result(id,content({ id: row.id, status: row.status,
      ...(row.status === "pending" ? { review_url: c.origin + "/settings/agent-connections/actions" } : {}) }));
    const ok = await runAgentAction(auth.sb,parsed.action,a.arguments).catch(() => false);
    const finish = await auth.sb.rpc("agent_action_finish",{ p_id: row.id, p_success: ok });
    if (ok) {
      for (const path of ["/schedule","/tasks","/jobs","/requests","/rentals","/warehouse","/bulletin","/support"])
        revalidatePath(path);
    }
    return result(id,content({ id: row.id, status: finish.error || finish.data !== true ? "running" : ok ? "succeeded" : "review",
      ...(finish.error || !ok ? { note: "Check the app before retrying; this request will not run again automatically." } : {}) }));
  }
  let query: string;
  if (name === "get_my_schedule" && Object.keys(a).length === 1 && typeof a.period === "string"
    && ["today","tomorrow","this week","next week","this month"].includes(a.period)) query = "Show my schedule " + a.period;
  else if (name === "get_my_quote_statuses" && Object.keys(a).length === 0) query = "Show my quotes";
  else return rpcError(id,-32602,"Unknown tool or invalid arguments");
  const r = await accountLookup(auth.sb,auth.user.id,query,true);
  return result(id,content(r.handled ? r.answer : "Information unavailable."));
}
