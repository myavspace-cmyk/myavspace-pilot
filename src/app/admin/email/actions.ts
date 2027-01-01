"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function done(here: string, err: unknown, msg: string): never {
  revalidatePath("/admin/email"); revalidatePath("/admin/email/log");
  if (err) adminRedirectFor(err, here);
  const [path, hash] = here.split("#");
  redirect(`${path}${path.includes("?") ? "&" : "?"}${new URLSearchParams(err ? { err: errMsg(err) } : { msg })}${hash ? `#${hash}` : ""}`);
}
export async function saveEmailType(f: FormData) {
  const sb = await createClient(); const key = v(f, "key");
  const { error } = await sb.rpc("admin_email_type_save", { p_key: key, p_subject: v(f, "subject"), p_body: String(f.get("body") ?? ""),
    p_button: v(f, "button_label"), p_enabled: f.get("enabled") === "1" || f.get("essential") === "1" });
  done(`/admin/email#t-${key}`, error, "Email template saved.");
}
export async function testEmailType(f: FormData) {
  const sb = await createClient(); const key = v(f, "key");
  done(`/admin/email#t-${key}`, (await sb.rpc("admin_email_test", { p_key: key })).error, "Sample queued to your address. It goes out within a minute once email is on.");
}
export async function switchEmail(f: FormData) {
  const sb = await createClient(); const on = v(f, "on") === "1";
  done("/admin/email", (await sb.rpc("admin_email_switch", { p_on: on })).error, on ? "Email sending is on." : "Email sending is off. New emails wait in the queue.");
}
export async function retryEmail(f: FormData) {
  const sb = await createClient(); const back = v(f, "back") || "/admin/email/log";
  done(back.startsWith("/admin/email") ? back : "/admin/email/log", (await sb.rpc("admin_email_retry", { p_id: Number(v(f, "id")) })).error, "Queued for another try.");
}
// Marketing emails held at send time because the mailing address was missing (migration 20261231030000).
export async function resumeHeld(f: FormData) {
  const sb = await createClient();
  const { data, error } = await sb.rpc("admin_email_resume_held", { p_confirm: Number(v(f, "confirm")) || -1 });
  done("/admin/email", error, `${data ?? 0} held Marketing email${data === 1 ? "" : "s"} resumed. They go out within a minute.`);
}
export async function discardHeld(f: FormData) {
  const sb = await createClient();
  const { data, error } = await sb.rpc("admin_email_discard_held", { p_confirm: Number(v(f, "confirm")) || -1 });
  done("/admin/email", error, `${data ?? 0} held Marketing email${data === 1 ? "" : "s"} will not be sent.`);
}
// Do-not-email list (migration 20270101230020): lifting keeps the entry as history; a spam complaint needs a note.
export async function unsuppressEmail(f: FormData) {
  const sb = await createClient();
  done("/admin/email/suppressions", (await sb.rpc("admin_email_unsuppress", { p_email: v(f, "email"), p_note: v(f, "note") })).error,
    "Removed from the do-not-email list. New emails to that address will go out again.");
}
export async function suppressEmail(f: FormData) {
  const sb = await createClient();
  done("/admin/email/suppressions", (await sb.rpc("admin_email_suppress", { p_email: v(f, "email"), p_note: v(f, "note") })).error,
    "Added to the do-not-email list. MyAVSpace won't email that address.");
}
