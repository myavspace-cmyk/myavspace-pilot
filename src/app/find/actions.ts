"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { guardCompanyContext, guardWorkspaceOrg } from "@/lib/workspace-guard";

export async function addToRoster(f: FormData) {
  await guardWorkspaceOrg(String(f.get("org") ?? ""));
  const sb = await createClient();
  const q = String(f.get("q") ?? "");
  const r = await sb.rpc("add_to_roster", { p_labor_org: String(f.get("org") ?? ""), p_user: String(f.get("user") ?? "") });
  revalidatePath("/find");
  redirect(`/find?q=${encodeURIComponent(q)}&${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : "msg=Added+to+your+crew+list."}`);
}
