"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const UUID = /^[0-9a-f-]{36}$/i;
export async function createTicket(f: FormData) {
  const sb = await createClient();
  const type = v(f, "type"); const id = v(f, "id");
  const { data, error } = await sb.rpc("support_create", { p_kind: v(f, "kind"), p_subject: v(f, "subject"), p_body: v(f, "body"),
    p_target_type: type && UUID.test(id) ? type : null, p_target_id: type && UUID.test(id) ? id : null });
  const back = v(f, "back") || "/support/new";
  if (error) redirect(`${back}${back.includes("?") ? "&" : "?"}err=${encodeURIComponent(error.message)}`);
  redirect(`/support/${data}?msg=${encodeURIComponent("Sent. We'll reply here and in your notifications.")}`);
}
export async function replyTicket(f: FormData) {
  const sb = await createClient(); const id = v(f, "id");
  const { error } = await sb.rpc("support_reply", { p_id: id, p_body: v(f, "body") });
  redirect(`/support/${id}?${error ? `err=${encodeURIComponent(error.message)}` : "msg=Reply+sent."}`);
}
export async function closeTicket(f: FormData) {
  const sb = await createClient(); const id = v(f, "id");
  const { error } = await sb.rpc("support_close", { p_id: id });
  redirect(`/support/${id}?${error ? `err=${encodeURIComponent(error.message)}` : "msg=Closed.+Thanks!"}`);
}
