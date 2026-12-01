"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function done(r: { error: unknown }, msg: string, tab: string): never {
  revalidatePath("/suggest");
  const t = tab && tab !== "all" ? `tab=${tab}&` : "";
  redirect(`/suggest?${t}${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent(msg)}`}`);
}
export async function saveSuggestion(f: FormData) {
  const sb = await createClient();
  const scope = v(f, "scope");
  done(await sb.rpc("save_suggestion", { p_scope: scope, p_title: v(f, "title"), p_body: v(f, "body"), p_area: v(f, "area") }),
    scope === "app" ? "Suggestion posted to MyAVSpace for voting." : "Suggestion shared with your workspace.", v(f, "tab"));
}
export async function voteSuggestion(f: FormData) {
  const sb = await createClient();
  const on = v(f, "on") === "1";
  done(await sb.rpc("vote_suggestion", { p_id: v(f, "id"), p_on: on }), on ? "Vote added." : "Vote withdrawn.", v(f, "tab"));
}
export async function decideSuggestion(f: FormData) {
  const sb = await createClient();
  const st = v(f, "status");
  done(await sb.rpc("decide_suggestion", { p_id: v(f, "id"), p_status: st, p_note: v(f, "note") }), `Marked ${st}.`, v(f, "tab"));
}
export async function setThreshold(f: FormData) {
  const sb = await createClient();
  done(await sb.rpc("set_suggestion_threshold", { p_id: v(f, "id"), p_threshold: Number(v(f, "threshold")) || 2 }), "Vote threshold updated.", v(f, "tab"));
}
export async function removeSuggestion(f: FormData) {
  const sb = await createClient();
  done(await sb.rpc("remove_suggestion", { p_id: v(f, "id") }), "Suggestion removed.", v(f, "tab"));
}
