"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { adminRedirectFor } from "@/lib/admin";
import { SHARE_WORKSTATIONS, type ShareWorkstation } from "@/lib/share-marketing";

export async function saveShareTemplate(f: FormData) {
  const here = "/admin/share-marketing";
  const workstation = String(f.get("workstation") ?? "") as ShareWorkstation;
  const body = String(f.get("body") ?? "").trim();
  const version = Number(f.get("version"));
  if (!SHARE_WORKSTATIONS.includes(workstation) || !body || body.length > 1200 || !Number.isSafeInteger(version) || version < 1)
    redirect(here + "?err=" + encodeURIComponent("Check the message and reload the page."));
  const sb = await createClient();
  const { error } = await sb.rpc("share_admin_save", { p_workstation: workstation, p_body: body,
    p_enabled: f.get("enabled") === "1", p_version: version });
  if (error) {
    adminRedirectFor(error, here);
    redirect(here + "?err=" + encodeURIComponent(error.message));
  }
  revalidatePath(here);
  redirect(here + "?msg=" + encodeURIComponent("Share template saved."));
}
