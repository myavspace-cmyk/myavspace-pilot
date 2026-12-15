"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { guardPersonal, guardRecord, guardWorkspaceOrg } from "@/lib/workspace-guard";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const safeBack = (b: string, d: string) => (/^\/[a-z0-9/_-]*$/i.test(b) ? b : d);
function done(back: string, r: { error: unknown }, msg: string): never {
  revalidatePath(back);
  redirect(`${back}?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent(msg)}`}`);
}
// "2026-12-10T14:00" typed as Eastern time -> ISO timestamp
function etToIso(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const asUtc = new Date(`${local}:00Z`);
  const tz = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" }).formatToParts(asUtc).find((p) => p.type === "timeZoneName")?.value ?? "GMT-5";
  const m = /GMT([+-]\d+)(?::(\d+))?/.exec(tz);
  const off = m ? Number(m[1]) + (Number(m[2] ?? 0) / 60) * Math.sign(Number(m[1])) : -5;
  return new Date(asUtc.getTime() - off * 3600_000).toISOString();
}

// Tech side
export async function requestEvaluation(f: FormData) {
  await guardPersonal();
  const sb = await createClient();
  const back = safeBack(v(f, "back"), "/quiz");
  done(back, await sb.rpc("request_evaluation", { p_org: v(f, "org"), p_position: v(f, "position"), p_note: v(f, "note") }),
    "Request sent. The company will schedule it and tell you here.");
}
export async function cancelEvaluation(f: FormData) {
  await guardPersonal();
  const sb = await createClient();
  const back = safeBack(v(f, "back"), "/quiz");
  done(back, await sb.rpc("cancel_evaluation", { p_id: v(f, "id") }), "Evaluation cancelled.");
}

// Company side
export async function saveOffer(f: FormData) {
  await guardWorkspaceOrg(String(f.get("org") ?? ""));
  const sb = await createClient();
  const fee = Number(v(f, "fee"));
  done("/evaluations", await sb.rpc("set_evaluation_offer", { p_org: v(f, "org"), p_position: v(f, "position"), p_fee: Number.isFinite(fee) ? fee : -1,
    p_location: v(f, "location"), p_note: v(f, "note"), p_active: v(f, "active") === "1" }), v(f, "active") === "1" ? "Evaluation offer saved." : "Evaluation offer turned off.");
}
export async function updateEvaluation(f: FormData) {
  await guardRecord("evaluation", v(f, "id"));
  const sb = await createClient();
  const action = v(f, "action");
  const msgs: Record<string, string> = { schedule: "Scheduled. The tech was notified.", decline: "Request declined.", paid: "Marked paid.", unpaid: "Marked unpaid.",
    pass: "Recorded as a pass. The tech now shows as Evaluated.", fail: "Recorded. The tech was told it wasn't a pass." };
  done("/evaluations", await sb.rpc("update_evaluation", { p_id: v(f, "id"), p_action: action, p_when: action === "schedule" ? etToIso(v(f, "when")) : null,
    p_location: v(f, "location"), p_note: v(f, "note") }), msgs[action] ?? "Saved.");
}

// Company admin: tick or untick a hands-on requirement during a scheduled evaluation.
export async function toggleCheck(f: FormData) {
  await guardRecord("evaluation", v(f, "request"));
  const sb = await createClient();
  done("/evaluations", await sb.rpc("set_evaluation_check", { p_request: v(f, "request"), p_requirement: v(f, "requirement"), p_checked: v(f, "on") === "1" }), "Checklist updated.");
}
