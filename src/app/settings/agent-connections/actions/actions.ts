"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { eligible } from "@/lib/agent-server";
import { featureOn } from "@/lib/flags";
import { parseAction } from "@/lib/agent-action-catalog";
import { runAgentAction } from "@/lib/agent-action-runner";
const page = "/settings/agent-connections/actions";
export async function decideAgentAction(form: FormData) {
  const id = String(form.get("id") ?? ""), decision = form.get("decision");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    || !["approve","reject"].includes(String(decision))) redirect(page + "?err=Invalid%20request");
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user || !featureOn("external_agent_connections") || !featureOn("external_agent_actions") || !(await eligible(sb)))
    redirect(page + "?err=Access%20unavailable");
  if (decision === "reject") {
    const r = await sb.rpc("agent_action_reject",{ p_id: id });
    redirect(page + (r.error || !r.data ? "?err=Unable%20to%20reject" : "?msg=Request%20rejected"));
  }
  const claim = await sb.rpc("agent_action_claim",{ p_id: id });
  const row = claim.data as { action: string; payload: unknown } | null;
  if (claim.error || !row || !parseAction(row.action,row.payload)) redirect(page + "?err=Request%20expired%20or%20unavailable");
  const ok = await runAgentAction(sb,row.action,row.payload).catch(() => false);
  await sb.rpc("agent_action_finish",{ p_id: id, p_success: ok });
  if (ok) for (const path of ["/schedule","/tasks","/jobs","/requests","/rentals","/warehouse","/bulletin","/support"]) revalidatePath(path);
  revalidatePath(page);
  redirect(page + (ok ? "?msg=Action%20completed" : "?err=Check%20the%20original%20page%20before%20retrying"));
}
