"use server";
import { guardPlanner } from "@/lib/workspace-guard";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

export async function requestQuotes(f: FormData) {
  const planner = await guardPlanner();
  const v = (k: string) => String(f.get(k) ?? "").trim();
  // Stale form: rendered under another planning company than the one active now. Refuse rather than file it elsewhere.
  if (planner && v("planner") !== planner) redirect(`/find-av?${new URLSearchParams({ err: "This form was opened in another workspace. Reload the page and try again." })}`);
  const sb = await createClient();
  const head = v("headcount");
  // Workspaces on: the active planning company is named explicitly. Off: the original function (unchanged behavior).
  const r = await sb.rpc(planner ? "create_brief_for" : "create_brief", {
    ...(planner ? { p_planner: planner } : {}),
    p_title: v("title"), p_venue: v("venue"), p_city: v("city"), p_start: v("start") || null, p_end: v("end") || v("start") || null,
    p_headcount: head ? Number(head) : null, p_needs: f.getAll("need").map(String), p_deadline: v("deadline") || null,
    p_orgs: f.getAll("org").map(String), p_note: v("note"),
  });
  if (r.error) {
    const back = new URLSearchParams({ err: errMsg(r.error), city: v("city"), q: v("q") });
    f.getAll("need").forEach((n) => back.append("need", String(n)));
    redirect(`/find-av?${back}`);
  }
  revalidatePath("/requests");
  redirect(`/requests?msg=${encodeURIComponent("Quote requests sent.")}`);
}
