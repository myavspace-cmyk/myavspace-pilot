"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
export async function revokeAgentConnection(form: FormData) {
  const id = String(form.get("id") ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    redirect("/settings/agent-connections?err=Invalid%20connection");
  const sb = await createClient();
  const { error } = await sb.auth.getUser();
  if (error) redirect("/login");
  const r = await sb.rpc("agent_grant_revoke", { p_id: id });
  revalidatePath("/settings/agent-connections");
  redirect("/settings/agent-connections?" + (r.error || r.data !== true ? "err=Unable%20to%20disconnect" : "msg=Connection%20disconnected"));
}
