"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

export async function saveTerms(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("set_roster_terms", {
    p_labor_org: String(f.get("org")), p_user: String(f.get("user")),
    p_rate: Number(f.get("rate") || 0), p_unit: String(f.get("unit") || "hour"), p_notes: String(f.get("notes") ?? ""),
  });
  revalidatePath("/crew");
  redirect(`/crew?${error ? `err=${encodeURIComponent(errMsg(error))}` : "msg=Crew terms saved."}`);
}
