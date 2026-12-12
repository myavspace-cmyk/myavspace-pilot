"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { guardPersonal, guardRecord, guardWorkspaceOrg } from "@/lib/workspace-guard";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function done(r: { error: unknown }, msg: string): never {
  revalidatePath("/jobs");
  redirect(`/jobs?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent(msg)}`}`);
}
export async function applyJob(f: FormData) {
  await guardPersonal();
  const sb = await createClient();
  done(await sb.rpc("apply_job", { p_job: v(f, "job"), p_note: v(f, "note") }), "Application sent.");
}
export async function withdrawJob(f: FormData) {
  await guardPersonal();
  const sb = await createClient();
  done(await sb.rpc("withdraw_job_application", { p_job: v(f, "job") }), "Application withdrawn.");
}
export async function saveJob(f: FormData) {
  await guardWorkspaceOrg(String(f.get("org") ?? ""));
  const sb = await createClient();
  const r = await sb.rpc("save_job", { p_org: v(f, "org"), p_title: v(f, "title"), p_type: v(f, "type"), p_location: v(f, "location"), p_pay: v(f, "pay"),
    p_description: v(f, "description"), p_requirements: String(f.get("requirements") ?? "") });
  if (!r.error && r.data && v(f, "position_id")) done(await sb.rpc("set_job_position", { p_job: r.data, p_position: v(f, "position_id") }), "Position posted.");
  done(r, "Position posted.");
}
export async function closeJob(f: FormData) {
  await guardRecord("job", v(f, "job"));
  const sb = await createClient();
  done(await sb.rpc("close_job", { p_job: v(f, "job") }), "Position closed.");
}
export async function setApplicant(f: FormData) {
  await guardRecord("job", v(f, "job"));
  const sb = await createClient();
  done(await sb.rpc("set_job_applicant", { p_job: v(f, "job"), p_user: v(f, "user"), p_status: v(f, "status") }), "Applicant updated.");
}
