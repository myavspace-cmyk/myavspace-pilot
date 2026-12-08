"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const HERE = "/admin/settings";
async function save(p: Record<string, unknown>, msg: string, anchor: string) {
  const sb = await createClient();
  const { error } = await sb.rpc("admin_platform_save", { p });
  revalidatePath(HERE); revalidatePath("/signup");
  if (error) adminRedirectFor(error, HERE);
  redirect(`${HERE}?${new URLSearchParams(error ? { err: errMsg(error) } : { msg })}#${anchor}`);
}
export async function saveBrand(f: FormData) {
  await save({ platform_name: v(f, "platform_name"), tagline: v(f, "tagline"), support_email: v(f, "support_email"), support_phone: v(f, "support_phone"),
    mailing_address: v(f, "mailing_address"), website_url: v(f, "website_url") }, "Contact details saved.", "brand");
}
export async function saveMarkets(f: FormData) {
  await save({ markets: v(f, "markets").split(/\n+/).map((x) => x.trim()).filter(Boolean) }, "Markets saved.", "markets");
}
export async function saveRegistration(f: FormData) {
  await save({ registration_open: f.get("open") === "1" ? "true" : "false", registration_types: f.getAll("types").map(String),
    registration_closed_message: v(f, "closed_message") }, f.get("open") === "1" ? "Registration settings saved." : "Registration is paused. The sign-up page shows your message.", "registration");
}
export async function saveDefaults(f: FormData) {
  await save({ timezone: v(f, "timezone"), allow_early_checkin: f.get("early_checkin") === "1" ? "true" : "false", allow_early_hours: f.get("early_hours") === "1" ? "true" : "false",
    comm_approval_threshold: v(f, "comm_threshold") }, "Defaults saved.", "defaults");
}
