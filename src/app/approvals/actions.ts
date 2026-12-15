"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { explainAnswer } from "@/lib/approvals";

// Same RPC as the show page (respond_change), returning to the approvals list. The server checks planner, status and
// that the revision answered is the latest one.
export async function answerChange(f: FormData) {
  if (!featureOn("change_approvals")) redirect("/");
  const v = (k: string) => String(f.get(k) ?? "").trim();
  const act = v("act");
  const sb = await createClient();
  const r = await sb.rpc("respond_change", { p_change: v("change"), p_rev: Number(v("rev")), p_action: act, p_note: v("note") });
  revalidatePath("/approvals"); revalidatePath(`/events/${v("event")}`);
  // Refused because it's already decided (double tap, second device)? Read what it is now and say so.
  const now = r.error ? await sb.from("change_requests").select("status").eq("id", v("change")).maybeSingle() : null;
  const out = explainAnswer(r.error ? errMsg(r.error) : null, (now?.data as { status: string } | null)?.status ?? null, act);
  redirect(`/approvals?${out.kind}=${encodeURIComponent(out.text)}`);
}
