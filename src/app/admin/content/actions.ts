"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const iso = (s: string) => (s ? new Date(s).toISOString() : null);
function done(here: string, err: unknown, msg: string): never {
  revalidatePath("/admin/content"); revalidatePath(here); revalidatePath("/", "layout");
  if (err) adminRedirectFor(err, here);
  redirect(`${here}?${new URLSearchParams(err ? { err: errMsg(err) } : { msg })}`);
}
export async function saveContent(f: FormData) {
  const sb = await createClient(); const id = v(f, "id");
  const { data, error } = await sb.rpc("admin_content_save", {
    p_id: id || null, p_kind: v(f, "kind"), p_slug: v(f, "slug"), p_title: v(f, "title"), p_body: String(f.get("body") ?? ""),
    p_link_url: v(f, "link_url"), p_link_label: v(f, "link_label"), p_audience: f.getAll("aud").map(String), p_sort: Number(v(f, "sort") || 0),
    p_publish_at: iso(v(f, "publish_at")), p_unpublish_at: iso(v(f, "unpublish_at")),
  });
  if (error) done(id ? `/admin/content/${id}` : "/admin/content", error, "");
  done(`/admin/content/${data}`, null, "Draft saved. Members don't see it until you publish.");
}
export async function publishContent(f: FormData) {
  const sb = await createClient(); const id = v(f, "id"); const here = `/admin/content/${id}`;
  const { data, error } = await sb.rpc("admin_content_publish", { p_id: id });
  done(here, error, data === "in_review" ? "Sent for review. Another administrator has to approve legal changes before they go live."
    : data === "scheduled" ? "Scheduled. It goes live at the publish time." : "Published. Members see it now.");
}
export async function reviewContent(f: FormData) {
  const sb = await createClient(); const id = v(f, "id"); const ok = v(f, "approve") === "1";
  done(`/admin/content/${id}`, (await sb.rpc("admin_content_review", { p_id: id, p_approve: ok, p_note: v(f, "note") })).error,
    ok ? "Approved and published." : "Sent back. The live version (if any) stays up.");
}
export async function contentStatus(f: FormData) {
  const sb = await createClient(); const id = v(f, "id"); const st = v(f, "status");
  done(`/admin/content/${id}`, (await sb.rpc("admin_content_status", { p_id: id, p_status: st })).error,
    st === "archived" ? "Archived." : st === "unpublish" ? "Unpublished. Members no longer see it." : "Withdrawn from review.");
}
export async function restoreContent(f: FormData) {
  const sb = await createClient(); const id = v(f, "id");
  done(`/admin/content/${id}`, (await sb.rpc("admin_content_restore", { p_id: id, p_version: Number(v(f, "version")) })).error,
    `Version ${v(f, "version")} copied into a new draft. Publish it to make it live.`);
}
