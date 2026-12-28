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

// Phone pings: which notifications ping, and quiet hours. Saved for every device this person turned alerts on.
export async function setPushPrefs(f: FormData) {
  const sb = await createClient();
  const level = String(f.get("level") ?? "urgent");
  const { error } = await sb.rpc("set_my_push_prefs", {
    p_level: ["urgent", "work", "all"].includes(level) ? level : "urgent",
    p_quiet_on: f.get("quiet_on") === "1",
    p_quiet_start: String(f.get("quiet_start") ?? "22:00").slice(0, 5),
    p_quiet_end: String(f.get("quiet_end") ?? "07:00").slice(0, 5),
    p_urgent_in_quiet: f.get("urgent_in_quiet") === "1",
    p_tz: String(f.get("tz") || "America/New_York").slice(0, 64),
  });
  redirect(`/settings?${error ? `err=${encodeURIComponent(error.message)}` : "msg=Phone+alert+choices+saved."}#alerts`);
}

export async function sendTestPing() {
  const sb = await createClient();
  const { error } = await sb.rpc("push_test");
  redirect(`/settings?${error ? `err=${encodeURIComponent(error.message)}` : "msg=Test+ping+queued.+It+should+arrive+within+a+minute."}#alerts`);
}
