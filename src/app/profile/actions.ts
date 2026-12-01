"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

export async function saveProfile(f: FormData) {
  const sb = await createClient();
  const v = (k: string) => String(f.get(k) ?? "");
  const { error } = await sb.rpc("update_my_profile", {
    p_full_name: v("full_name"), p_phone: v("phone"), p_role_title: v("role_title"), p_city: v("city"), p_skills: v("skills"), p_bio: v("bio"),
  });
  const disc = !error && f.get("disc_field") ? await sb.rpc("set_discoverable", { p_on: f.get("discoverable") === "on" }) : null;
  if (disc?.error) redirect(`/profile?err=${encodeURIComponent(errMsg(disc.error))}`);
  revalidatePath("/profile");
  redirect(`/profile?${error ? `err=${encodeURIComponent(errMsg(error))}` : "msg=Profile saved."}`);
}
