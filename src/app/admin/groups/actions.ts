"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";
import { featureOn } from "@/lib/flags";
import { GROUPS_FLAG, rulesFromForm } from "@/lib/groups";

const HERE = "/admin/groups";
async function run(fn: string, args: Record<string, unknown>, msg: string) {
  if (!featureOn(GROUPS_FLAG)) redirect("/admin");
  const { error } = await (await createClient()).rpc(fn, args);
  revalidatePath(HERE); if (error) adminRedirectFor(error, HERE);
  redirect(`${HERE}?${new URLSearchParams(error ? { err: errMsg(error) } : { msg })}`);
}
export async function saveRules(f: FormData) { await run("admin_group_rules_save", { p: rulesFromForm(f) }, "Group rules saved."); }
export async function pauseGroup(f: FormData) {
  const on = f.get("on") === "1";
  await run("admin_group_pause", { p_id: String(f.get("group") ?? ""), p_on: on, p_reason: String(f.get("reason") ?? "") || null }, on ? "Group paused. Its creator was told why." : "Group is active again.");
}
