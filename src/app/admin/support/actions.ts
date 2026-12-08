"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function done(here: string, err: unknown, msg: string): never {
  revalidatePath("/admin/support"); revalidatePath("/admin/marketplace"); revalidatePath(here);
  if (err) adminRedirectFor(err, here);
  redirect(`${here}${here.includes("?") ? "&" : "?"}${new URLSearchParams(err ? { err: errMsg(err) } : { msg })}`);
}
export async function updateTicket(f: FormData) {
  const sb = await createClient(); const id = v(f, "id");
  done(`/admin/support/${id}`, (await sb.rpc("admin_ticket_update", { p_id: id, p_status: v(f, "status"), p_priority: v(f, "priority"), p_assignee: v(f, "assignee") || null })).error, "Ticket updated.");
}
export async function replyTicketAdmin(f: FormData) {
  const sb = await createClient(); const id = v(f, "id"); const internal = f.get("internal") === "1";
  done(`/admin/support/${id}`, (await sb.rpc("admin_ticket_reply", { p_id: id, p_body: v(f, "body"), p_internal: internal, p_status: internal ? null : v(f, "status") })).error,
    internal ? "Internal note added (the member can't see it)." : "Reply sent. The member gets a notification.");
}
export async function moderate(f: FormData) {
  const sb = await createClient(); const hide = v(f, "hide") === "1";
  done(v(f, "back") || "/admin/marketplace", (await sb.rpc("admin_moderate", { p_type: v(f, "type"), p_id: v(f, "target"), p_hide: hide, p_reason: v(f, "reason"), p_ticket: v(f, "ticket") || null })).error,
    hide ? "Hidden. Only the owner and MyAVSpace admins can see it now, and the owner was told why." : "Restored. Members can see it again.");
}
