"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { validZone } from "@/lib/time-zones";

export async function requestQuotes(f: FormData) {
  const sb = await createClient();
  const v = (k: string) => String(f.get(k) ?? "").trim();
  const head = v("headcount");
  // Venue time zone: only sent once venue_time_zones is on (after database stage 1). Until then, today's call.
  const zoneOn = featureOn("venue_time_zones");
  if (zoneOn && !validZone(v("time_zone"))) redirect(`/find-av?${new URLSearchParams({ err: "Choose the venue's time zone.", city: v("city"), q: v("q") })}`);
  const r = await sb.rpc("create_brief", {
    p_title: v("title"), p_venue: v("venue"), p_city: v("city"), p_start: v("start") || null, p_end: v("end") || v("start") || null,
    p_headcount: head ? Number(head) : null, p_needs: f.getAll("need").map(String), p_deadline: v("deadline") || null,
    p_orgs: f.getAll("org").map(String), p_note: v("note"),
    ...(zoneOn ? { p_time_zone: v("time_zone") } : {}),
  });
  if (r.error) {
    const back = new URLSearchParams({ err: errMsg(r.error), city: v("city"), q: v("q") });
    f.getAll("need").forEach((n) => back.append("need", String(n)));
    redirect(`/find-av?${back}`);
  }
  revalidatePath("/requests");
  redirect(`/requests?msg=${encodeURIComponent("Quote requests sent.")}`);
}
