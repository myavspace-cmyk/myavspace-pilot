"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";

const HERE = "/admin/fees";
const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const n = (f: FormData, k: string) => (v(f, k) === "" ? null : Number(v(f, k)));

export async function saveFeeRule(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("admin_fee_rule_save", {
    p_id: v(f, "id") || null, p_service: v(f, "service"), p_category: v(f, "category"), p_kind: v(f, "kind"), p_value: n(f, "value") ?? 0,
    p_min: n(f, "min"), p_max: n(f, "max"), p_starts_on: v(f, "starts_on") || null, p_ends_on: v(f, "ends_on") || null, p_active: f.get("active") === "1", p_note: v(f, "note"),
  });
  revalidatePath(HERE);
  if (error) adminRedirectFor(error, HERE);
  redirect(`${HERE}?${new URLSearchParams(error ? { err: errMsg(error) } : { msg: "Fee rule saved. Nothing is charged until payments are connected." })}#rules`);
}
