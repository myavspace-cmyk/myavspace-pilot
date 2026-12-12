"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { guardRecord, guardWorkspaceOrg } from "@/lib/workspace-guard";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function done(r: { error: unknown }, msg: string): never {
  revalidatePath("/bulletin");
  redirect(`/bulletin?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent(msg)}`}`);
}
export async function savePost(f: FormData) {
  await guardWorkspaceOrg(String(f.get("org") ?? ""));
  const sb = await createClient();
  done(await sb.rpc("save_post", { p_org: v(f, "org"), p_kind: v(f, "kind"), p_audience: v(f, "audience"), p_title: v(f, "title"), p_body: v(f, "body"), p_event: v(f, "event") || null }), "Posted.");
}
export async function pinPost(f: FormData) {
  await guardRecord("post", v(f, "post"));
  const sb = await createClient();
  done(await sb.rpc("pin_post", { p_post: v(f, "post"), p_pinned: v(f, "pin") === "1" }), v(f, "pin") === "1" ? "Pinned." : "Unpinned.");
}
export async function removePost(f: FormData) {
  await guardRecord("post", v(f, "post"));
  const sb = await createClient();
  done(await sb.rpc("remove_post", { p_post: v(f, "post") }), "Post removed.");
}
