"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { featureOn } from "@/lib/flags";
export async function updateAeAccount(f: FormData) {
  if (!featureOn("account_executives")) redirect("/");
  const sb = await createClient();
  const { error } = await sb.rpc("ae_update", {
    p_client: String(f.get("client") ?? ""), p_field: String(f.get("field") ?? ""), p_value: String(f.get("value") ?? ""),
  });
  revalidatePath("/account-executive");
  redirect("/account-executive?" + new URLSearchParams(error ? { err: errMsg(error) } : { msg: "Account updated." }));
}
