"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { checkTaskTitle } from "@/lib/check-task";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// "Add as task" from a labor and gear check. Uses the existing save_task function (membership, event role and title are
// checked in the database). Ships disabled: the switch is checked here too, so the action can't be called directly while off.
export async function addCheckTask(f: FormData) {
  const ev = String(f.get("event") ?? ""), org = String(f.get("org") ?? ""), text = String(f.get("text") ?? "");
  if (!UUID.test(ev)) redirect("/");
  const back = `/events/${ev}`;
  if (!featureOn("consistency_checks") || !featureOn("check_tasks")) redirect(`${back}?err=${encodeURIComponent("This feature isn't turned on.")}`);
  if (!UUID.test(org) || !text.trim()) redirect(`${back}?err=${encodeURIComponent("Couldn't add that task.")}`);
  const sb = await createClient();
  const title = checkTaskTitle(text);
  const { data: dup } = await sb.from("tasks").select("id").eq("event_id", ev).eq("org_id", org).eq("done", false).is("removed_at", null).eq("title", title).limit(1);
  if (dup?.length) redirect(`${back}?msg=${encodeURIComponent("That task is already on the list.")}`);
  const r = await sb.rpc("save_task", { p_org: org, p_title: title, p_owner: null, p_due: null, p_event: ev });
  redirect(`${back}?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent("Task added. Assign it on Tasks.")}`}`);
}
