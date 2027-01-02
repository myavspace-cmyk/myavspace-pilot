"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { GROUPS_FLAG, INVITE_COOKIE, isId, isToken } from "@/lib/groups";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const to = (path: string, error: unknown, msg?: string): never => redirect(`${path}${error || msg ? `?${new URLSearchParams(error ? { err: errMsg(error) } : { msg: msg! })}` : ""}`);
async function db() { if (!featureOn(GROUPS_FLAG)) redirect("/messages"); return createClient(); }
function gid(f: FormData) { const id = v(f, "group"); if (!isId(id)) redirect("/messages"); return id; }

export async function createGroup(f: FormData) {
  const { data, error } = await (await db()).rpc("msg_group_create", { p_title: v(f, "title"), p_details: v(f, "details"), p_color: v(f, "color") });
  if (error) to("/messages/groups/new", error);
  revalidatePath("/messages"); to(`/messages/groups/${data}/settings`, null, "Group created. Share the link to invite people.");
}
export async function saveGroup(f: FormData) {
  const id = gid(f); const p: Record<string, string> = {};
  for (const k of ["title", "details", "color", "join_mode", "post_mode", "photo_mode", "ai_mod", "backdrop"]) if (f.has(k)) p[k] = v(f, k);
  const { error } = await (await db()).rpc("msg_group_save", { p_id: id, p });
  revalidatePath(`/messages/groups/${id}`); to(`/messages/groups/${id}/settings`, error, "Group settings saved.");
}
export async function setInvite(f: FormData) {
  const id = gid(f); const a = v(f, "action");
  const { error } = await (await db()).rpc("msg_group_invite", { p_id: id, p_action: a });
  to(`/messages/groups/${id}/settings`, error, a === "new" ? "New link ready. The old one no longer works." : a === "on" ? "Link turned on." : "Link turned off.");
}
const DONE: Record<string, string> = { approve: "Approved.", decline: "Declined.", remove: "Removed from the group. They were told the reason.", restore: "They're back in the group.", make_admin: "Sub admin added.", drop_admin: "They're a regular member now." };
export async function memberAction(f: FormData) {
  const id = gid(f); const a = v(f, "action");
  const { error } = await (await db()).rpc("msg_group_member", { p_id: id, p_user: v(f, "user"), p_action: a, p_reason: v(f, "reason") || null, p_note: v(f, "note") || null });
  revalidatePath(`/messages/groups/${id}`); to(`/messages/groups/${id}/settings`, error, DONE[a] ?? "Saved.");
}
export async function myAction(f: FormData) {
  const id = gid(f); const a = v(f, "action");
  const { error } = await (await db()).rpc("msg_group_me", { p_id: id, p_action: a });
  revalidatePath("/messages");
  if (!error && ["leave", "close", "cancel"].includes(a)) to("/messages", null, a === "leave" ? "You left the group." : a === "close" ? "Group closed. Members can still read it." : "Request canceled.");
  to(a === "cancel" ? "/messages" : `/messages/groups/${id}/settings`, error, a === "mute" ? "Alerts are off for this group." : "Alerts are on for this group.");
}
export async function joinGroup() {
  const jar = await cookies(); const t = jar.get(INVITE_COOKIE)?.value;
  if (!isToken(t)) redirect("/messages");
  const { data, error } = await (await db()).rpc("msg_group_join", { p_token: t });
  if (error) to("/messages/join", error);
  jar.delete(INVITE_COOKIE); revalidatePath("/messages");
  const r = data as { id: string; status: string };
  if (r.status === "pending") to("/messages", null, "Request sent. You'll get a notification when a group admin lets you in.");
  redirect(`/messages/groups/${r.id}`);
}
export async function skipInvite() { (await cookies()).delete(INVITE_COOKIE); redirect("/messages"); }

// Asks the checker to look at a waiting message. The database, not this answer, decides whether it posts; if the
// checker can't be reached, the message waits for a group admin.
async function checkMessage(sb: Awaited<ReturnType<typeof createClient>>, message: number) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return;
  await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/moderate-group-message`, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(20000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "" }, body: JSON.stringify({ message }) }).catch(() => null);
}
export async function reviewMessage(f: FormData) {
  const id = gid(f); const yes = v(f, "ok") === "1";
  const { error } = await (await db()).rpc("msg_group_review", { p_message: Number(v(f, "message")), p_ok: yes });
  revalidatePath(`/messages/groups/${id}`, "layout"); to(`/messages/groups/${id}/review`, error, yes ? "Posted to the group." : "Not posted.");
}

// Called from the browser components; each returns an error message or null.
export async function postMessage(group: string, body: string, photo: string | null, reply: number | null = null): Promise<string | null> {
  const sb = await db();
  let { data, error } = await sb.rpc("msg_group_send", { p_id: group, p_body: body, p_photo: photo, ...(reply ? { p_reply: reply } : {}) });
  // Before the moderator's database update is applied, the earlier call still works.
  if (error?.code === "PGRST202" && !reply) ({ data, error } = await sb.rpc("msg_group_post", { p_id: group, p_body: body, p_photo: photo }));
  const sent = data as { id?: number; state?: string } | null;
  if (!error && sent?.state === "checking" && sent.id) await checkMessage(sb, sent.id);
  if (!error) revalidatePath(`/messages/groups/${group}`);
  return error ? errMsg(error) : null;
}
export async function setGroupPhoto(group: string, photo: string | null, where: "photo" | "backdrop_photo" = "photo"): Promise<string | null> {
  const { error } = await (await db()).rpc("msg_group_save", { p_id: group, p: { [where === "backdrop_photo" ? "backdrop_photo" : "photo"]: photo ?? "" } });
  if (!error) revalidatePath(`/messages/groups/${group}`, "layout");
  return error ? errMsg(error) : null;
}
export async function markRead(group: string) { await (await db()).rpc("msg_group_me", { p_id: group, p_action: "read" }); }
const say = (group: string, error: unknown): string | null => { revalidatePath(`/messages/groups/${group}`); return error ? errMsg(error) : null; };
export async function deleteMessage(group: string, message: number): Promise<string | null> { return say(group, (await (await db()).rpc("msg_group_unpost", { p_message: message })).error); }
export async function reactTo(group: string, message: number, emoji: string): Promise<string | null> { return say(group, (await (await db()).rpc("msg_group_react", { p_message: message, p_emoji: emoji })).error); }
export async function reportMessage(message: number, why: string): Promise<string | null> {
  const { error } = await (await db()).rpc("msg_group_report", { p_message: message, p_why: why });
  return error ? errMsg(error) : null;
}
