"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { adminRedirectFor } from "@/lib/admin";
import { errMsg } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { validAePermissions } from "@/lib/account-executive";
const HERE = "/admin/account-executives";
const value = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function finish(error: unknown, msg: string, staff: string): never {
  revalidatePath(HERE);
  if (error) adminRedirectFor(error, HERE);
  const q = new URLSearchParams(error ? { err: errMsg(error) } : { msg });
  if (/^[0-9a-f-]{36}$/i.test(staff)) q.set("staff", staff);
  redirect(HERE + "?" + q);
}
export async function saveAeStaff(f: FormData) {
  if (!featureOn("account_executives")) redirect("/");
  const permissions = f.getAll("permission").map(String);
  if (!validAePermissions(permissions)) finish("Invalid permissions. Select View assigned accounts first.", "", value(f, "staff"));
  const sb = await createClient();
  const { error } = await sb.rpc("ae_set_staff", { p_user: value(f, "staff"), p_active: f.get("active") === "on", p_permissions: permissions });
  finish(error, "Account Executive permissions saved.", value(f, "staff"));
}
export async function assignAeClient(f: FormData) {
  if (!featureOn("account_executives")) redirect("/");
  const sb = await createClient();
  const assigned = value(f, "assigned") === "1";
  const { error } = await sb.rpc("ae_assign", { p_staff: value(f, "staff"), p_client: value(f, "client"), p_assigned: assigned });
  finish(error, assigned ? "Account assigned." : "Account removed.", value(f, "staff"));
}
