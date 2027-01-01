"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { autoLogoutCookie, COOKIE_MAX_AGE, LAST_ACTIVE_COOKIE, parseChoice } from "@/lib/auto-logout";
import { createClient } from "@/lib/supabase/server";

// Auto logout after inactivity: kept on this device for this account, in cookies only the server can read or write.
// Off is refused for MAVS administrators, and also when that can't be checked.
export async function setAutoLogout(value: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const choice = parseChoice(value);
  if (!choice) return { ok: false, error: "Pick one of the times shown." };
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { ok: false, error: "Your session ended. Log in again." };
  if (choice === "off") {
    const { data, error } = await sb.rpc("my_admin");
    if (error) return { ok: false, error: "That didn't save. Try again." };
    if (((data as unknown[] | null) ?? []).length > 0) return { ok: false, error: "Off isn't available for administrator accounts." };
  }
  const jar = await cookies();
  const opts = { path: "/", maxAge: COOKIE_MAX_AGE, sameSite: "lax" as const, httpOnly: true, secure: process.env.NODE_ENV === "production" };
  jar.set(autoLogoutCookie(user.id), choice, opts);
  jar.set(LAST_ACTIVE_COOKIE, String(Date.now()), opts);
  return { ok: true };
}

export async function setMessagePrefs(f: FormData) {
  const sb = await createClient();
  let { error } = await sb.rpc("set_message_prefs", { p_in_app: f.get("in_app") === "1", p_email: f.get("email") === "1", p_reminders: f.get("reminders") === "1" });
  if (!error) {
    // Reminder types shown on the page but left unticked are turned off; the daily summary choice is a radio.
    const shown = String(f.get("reminder_types_shown") ?? "").split(",").filter(Boolean);
    const on = new Set(f.getAll("reminder_type").map(String));
    ({ error } = await sb.rpc("set_email_choices", { p_off: shown.filter((k) => !on.has(k)), p_digest: f.get("digest") === "1" }));
  }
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
