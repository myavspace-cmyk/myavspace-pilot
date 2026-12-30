import { createClient as makeClient, type SupabaseClient } from "@supabase/supabase-js";
import { SITE_URL, SUPABASE_ANON_KEY, SUPABASE_URL } from "./env";
import { featureOn } from "./flags";
import { agentConfig } from "./agent-oauth-policy";
import { approvedAccount } from "./voice-assistant-policy";

export function agentSettings() {
  const secret = process.env.MAVS_AGENT_TOKEN_SECRET ?? "";
  if (!featureOn("external_agent_connections") || !/^[a-fA-F0-9]{64}$/.test(secret)) return null;
  const config = agentConfig(SITE_URL, process.env.MAVS_AGENT_CLIENT_ID, process.env.MAVS_AGENT_REDIRECT_URI);
  return config ? { ...config, key: Buffer.from(secret, "hex") } : null;
}
export { hash, equalSecret, seal, unseal } from "./agent-crypto";
export function scopedClient(jwt: string): SupabaseClient {
  return makeClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: "Bearer " + jwt } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
export async function eligible(sb: SupabaseClient, grantId?: string): Promise<boolean> {
  const [state, email, paid] = await Promise.all([
    sb.rpc("my_account_state"), sb.rpc("my_email_verified"),
    grantId ? sb.rpc("agent_grant_valid", { p_id: grantId }) : sb.rpc("agent_paid_entitled"),
  ]);
  return !state.error && !email.error && !paid.error && approvedAccount(state.data) && email.data === true && paid.data === true;
}
export type AgentToken = { jwt: string; grant: string; client: string; resource: string; exp: number; scopes?: string[] };
export async function authenticateAgent(t: AgentToken | null, config: NonNullable<ReturnType<typeof agentSettings>>) {
  if (!t || typeof t.jwt !== "string" || typeof t.grant !== "string" || !Number.isSafeInteger(t.exp)
    || t.exp <= Math.floor(Date.now()/1000) || t.client !== config.clientId || t.resource !== config.resource) return null;
  const sb = scopedClient(t.jwt);
  const { data: { user }, error } = await sb.auth.getUser(t.jwt);
  if (error || !user || !(await eligible(sb, t.grant))) return null;
  return { sb, user };
}
export const noStore = { "Cache-Control": "no-store", "Pragma": "no-cache" };
export const jsonError = (error: string, status: number) => Response.json({ error }, { status, headers: noStore });
export async function boundedText(req: Request, limit: number): Promise<string | null> {
  const length = req.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > limit)) return null;
  if (!req.body) return null;
  const reader = req.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } catch { return null; }
}
