"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { guardRecord, guardWorkspaceOrg } from "@/lib/workspace-guard";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function done(r: { error: unknown }, msg: string, tab: string): never {
  revalidatePath("/tasks");
  const t = tab && tab !== "all" ? `tab=${tab}&` : "";
  redirect(`/tasks?${t}${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent(msg)}`}`);
}
export async function saveTask(f: FormData) {
  await guardWorkspaceOrg(String(f.get("org") ?? ""));
  const sb = await createClient();
  done(await sb.rpc("save_task", { p_org: v(f, "org"), p_title: v(f, "title"), p_owner: v(f, "owner") || null, p_due: v(f, "due") || null, p_event: v(f, "event") || null }), "Task added.", v(f, "tab"));
}
export async function toggleTask(f: FormData) {
  await guardRecord("task", v(f, "task"));
  const sb = await createClient();
  const on = v(f, "done") === "1";
  done(await sb.rpc("set_task_done", { p_task: v(f, "task"), p_done: on }), on ? "Task done." : "Task reopened.", v(f, "tab"));
}
export async function removeTask(f: FormData) {
  await guardRecord("task", v(f, "task"));
  const sb = await createClient();
  done(await sb.rpc("remove_task", { p_task: v(f, "task") }), "Task removed.", v(f, "tab"));
}
