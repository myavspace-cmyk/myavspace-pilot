"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// Used by MyAVSpace admins (/admin/signups) and by company admins for coworkers (/team).
export async function decideSignup(f: FormData) {
  const sb = await createClient();
  const approve = v(f, "approve") === "1";
  const back = v(f, "back") === "/team" ? "/team" : "/admin/signups";
  const { error } = await sb.rpc("decide_signup", { p_id: v(f, "id"), p_approve: approve, p_role: v(f, "role") || "member", p_reason: v(f, "reason") });
  revalidatePath(back);
  redirect(`${back}?${error ? `err=${encodeURIComponent(errMsg(error))}` : `msg=${encodeURIComponent(approve
    ? `Approved. ${v(f, "email")} can now sign in on the sign-in page with that email.`
    : "Request declined.")}`}`);
}
