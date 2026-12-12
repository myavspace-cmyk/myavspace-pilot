"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { guardPersonal, guardRecord, guardWorkspaceOrg } from "@/lib/workspace-guard";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function done(r: { error: unknown }, msg: string): never {
  revalidatePath("/classes");
  redirect(`/classes?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent(msg)}`}`);
}
export async function registerClass(f: FormData) {
  await guardPersonal();
  const sb = await createClient();
  const on = v(f, "on") === "1";
  done(await sb.rpc("register_class", { p_class: v(f, "class"), p_on: on }), on ? "You're registered." : "Registration cancelled.");
}
export async function saveClass(f: FormData) {
  await guardWorkspaceOrg(String(f.get("org") ?? ""));
  const sb = await createClient();
  done(await sb.rpc("save_class", { p_org: v(f, "org"), p_title: v(f, "title"), p_instructor: v(f, "instructor"), p_provider: v(f, "provider"), p_date: v(f, "date") || null,
    p_time: v(f, "time") || null, p_duration: v(f, "duration"), p_format: v(f, "format"), p_location: v(f, "location"), p_price: Number(v(f, "price") || 0),
    p_seats: Number(v(f, "seats") || 20), p_level: v(f, "level"), p_description: v(f, "description"),
    p_position: /^[0-9a-f-]{36}$/i.test(v(f, "position")) ? v(f, "position") : null }), "Class listed.");
}
export async function cancelClass(f: FormData) {
  await guardRecord("class", v(f, "class"));
  const sb = await createClient();
  done(await sb.rpc("cancel_class", { p_class: v(f, "class") }), "Class cancelled. Registered people were notified.");
}
