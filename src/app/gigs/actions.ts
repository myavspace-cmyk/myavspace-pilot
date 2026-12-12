"use server";
import { guardPersonal, guardRecord } from "@/lib/workspace-guard";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function done(r: { error: unknown }, msg: string): never {
  revalidatePath("/gigs");
  redirect(`/gigs?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent(msg)}`}`);
}

export async function applyGig(f: FormData) {
  await guardPersonal();
  const sb = await createClient();
  done(await sb.rpc("apply_gig", { p_gig: v(f, "gig"), p_note: v(f, "note") }), "Application sent.");
}
export async function withdrawGig(f: FormData) {
  await guardPersonal();
  const sb = await createClient();
  done(await sb.rpc("withdraw_application", { p_gig: v(f, "gig") }), "Application withdrawn.");
}
export async function selectApplicant(f: FormData) {
  await guardRecord("gig", String(f.get("gig") ?? ""));
  const sb = await createClient();
  done(await sb.rpc("select_applicant", { p_gig: v(f, "gig"), p_user: v(f, "user") }), "Added to your crew list and sent a booking offer.");
}
export async function closeGig(f: FormData) {
  await guardRecord("gig", String(f.get("gig") ?? ""));
  const sb = await createClient();
  done(await sb.rpc("close_gig", { p_gig: v(f, "gig") }), "Gig closed.");
}
