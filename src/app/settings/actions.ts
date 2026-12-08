"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function setTheme(f: FormData) {
  const t = String(f.get("theme") ?? "system");
  const jar = await cookies();
  jar.set("theme", ["light", "dark", "system"].includes(t) ? t : "system", { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  redirect("/settings?msg=Theme+saved.");
}

export async function setMessagePrefs(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("set_message_prefs", { p_in_app: f.get("in_app") === "1", p_email: f.get("email") === "1", p_reminders: f.get("reminders") === "1" });
  redirect(`/settings?${error ? `err=${encodeURIComponent(error.message)}` : "msg=Message+choices+saved."}#messages`);
}

export async function setAdPersonalization(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("set_ad_personalization", { p_on: f.get("on") === "1" });
  redirect(`/settings?${error ? `err=${encodeURIComponent(error.message)}` : "msg=Ad+preference+saved."}`);
}
