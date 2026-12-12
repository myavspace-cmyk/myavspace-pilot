"use server";
import { guardAssignment } from "@/lib/workspace-guard";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

export async function respondOffer(f: FormData) {
  await guardAssignment(String(f.get("offer") ?? ""));
  const sb = await createClient();
  const accept = f.get("accept") === "1";
  const { error } = await sb.rpc("respond_offer", { p_offer: String(f.get("offer")), p_accept: accept });
  revalidatePath("/schedule");
  redirect(`/schedule?v=agenda&${error ? `err=${encodeURIComponent(errMsg(error))}` : `msg=${accept ? "Booking confirmed." : "Offer declined."}`}`);
}

export async function respondCallChange(f: FormData) {
  await guardAssignment(String(f.get("offer") ?? ""));
  const sb = await createClient();
  const ok = f.get("ok") === "1";
  const { error } = await sb.rpc("respond_call_change", { p_offer: String(f.get("offer")), p_can_make: ok });
  revalidatePath("/schedule");
  redirect(`/schedule?v=agenda&${error ? `err=${encodeURIComponent(errMsg(error))}` : `msg=${encodeURIComponent(ok ? "Thanks. You're confirmed for the new call." : "Got it. The labor company has been told you're unavailable.")}`}`);
}

export async function submitHours(f: FormData) {
  await guardAssignment(String(f.get("offer") ?? ""));
  const sb = await createClient();
  const { error } = await sb.rpc("submit_hours", {
    p_offer: String(f.get("offer")), p_in: String(f.get("in")), p_out: String(f.get("out")),
    p_break: Number(f.get("break") || 0), p_note: String(f.get("note") ?? ""),
  });
  revalidatePath("/schedule");
  redirect(`/schedule?v=agenda&${error ? `err=${encodeURIComponent(errMsg(error))}` : "msg=Worked hours submitted."}`);
}
