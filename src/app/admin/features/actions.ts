"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";

const HERE = "/admin/features";
const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const lines = (s: string) => s.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
const iso = (s: string) => (s ? new Date(s).toISOString() : "");
function done(err: unknown, msg: string): never {
  revalidatePath(HERE); revalidatePath("/", "layout");
  if (err) adminRedirectFor(err, HERE);
  redirect(`${HERE}?${new URLSearchParams(err ? { err: errMsg(err) } : { msg })}`);
}
export async function saveFeature(f: FormData) {
  const sb = await createClient();
  done((await sb.rpc("admin_feature_save", { p_key: v(f, "key"), p: {
    status: v(f, "status"), categories: f.getAll("cats").map(String), plans: f.getAll("plans").map(String), markets: lines(v(f, "markets")),
    rollout_pct: v(f, "rollout") || "100", allow_emails: lines(v(f, "allow")), block_emails: lines(v(f, "block")),
    starts_at: iso(v(f, "starts_at")), ends_at: iso(v(f, "ends_at")), off_message: v(f, "off_message"),
  } })).error, `${v(f, "name")} saved.`);
}
export async function emergency(f: FormData) {
  const sb = await createClient(); const off = v(f, "off") === "1";
  done((await sb.rpc("admin_feature_emergency", { p_key: v(f, "key"), p_off: off, p_reason: v(f, "reason") })).error,
    off ? `${v(f, "name")} is shut off for everyone.` : `${v(f, "name")} emergency shutdown lifted.`);
}
export async function maintenance(f: FormData) {
  const sb = await createClient(); const on = v(f, "on") === "1";
  done((await sb.rpc("admin_maintenance", { p_on: on, p_message: v(f, "message"), p_until: v(f, "until") })).error,
    on ? "Maintenance mode is on. Members see the maintenance page; admins can still work here." : "Maintenance mode is off.");
}
