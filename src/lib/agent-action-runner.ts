import type { SupabaseClient } from "@supabase/supabase-js";
import { financeWriteDenied, orgFinanceAccess } from "./finance-access";
import { parseAction } from "./agent-action-catalog";

// Run only a validated, fixed RPC through the user's own Supabase session.
// Existing RPC authorization remains in force. Mirror additional app-side guards.
export async function runAgentAction(sb: SupabaseClient, action: unknown, payload: unknown): Promise<boolean> {
  const parsed = parseAction(action,payload);
  if (!parsed) return false;
  if ((parsed.action === "save_quote" || parsed.action === "save_invoice")
    && await financeWriteDenied(sb,parsed.args.p_event as string)) return false;
  if (parsed.action === "respond_quote_request") {
    const q = await sb.from("quote_requests").select("production_org").eq("id",parsed.args.p_req as string).maybeSingle();
    if (q.error || !q.data || !(await orgFinanceAccess(sb,q.data.production_org as string)).write) return false;
  }
  try {
    const r = await sb.rpc(parsed.action,parsed.args);
    return !r.error;
  } catch { return false; }
}
