"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";
import { paramsFrom, type BatchKind } from "@/lib/batch";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const uuidRe = /^[0-9a-f-]{36}$/i;

// Prepare a change: the database runs it as a dry run and stores the preview. Nothing changes until it's confirmed.
export async function createBatch(f: FormData) {
  const kind = v(f, "kind") as BatchKind;
  const back = v(f, "back") || (kind === "membership" ? "/admin/memberships" : "/admin/signups");
  const action = v(f, "action");
  const mode = v(f, "mode") || "selected";
  const sb = await createClient();
  let targets: string[] = [];
  let selection = "";
  if (mode === "all") {
    if (kind === "membership") {
      const { data } = await sb.rpc("admin_memberships");
      targets = ((data as { payer: string }[] | null) ?? []).map((r) => r.payer);
    } else {
      const { data } = await sb.rpc("admin_accounts");
      targets = ((data as { user_id: string }[] | null) ?? []).map((r) => r.user_id);
    }
    selection = "All eligible accounts";
  } else if (mode === "filtered") {
    targets = v(f, "filtered_ids").split(",");
    selection = `All matching: ${v(f, "filter_label") || "current filters"}`;
  } else {
    targets = f.getAll("t").map(String);
    selection = `${targets.length} selected`;
  }
  targets = [...new Set(targets.filter((t) => uuidRe.test(t)))];
  const fail = (m: string): never => redirect(`${back}${back.includes("?") ? "&" : "?"}err=${encodeURIComponent(m)}`);
  if (!action) fail("Choose what to change.");
  if (targets.length === 0) fail("Select at least one account.");
  const { data, error } = await sb.rpc("admin_batch_create", {
    p_kind: kind, p_action: action, p_params: paramsFrom(action, f), p_targets: targets, p_selection: selection,
    p_reason: v(f, "reason"), p_effective_on: v(f, "effective_on") || null, p_all: mode === "all",
  });
  if (error) { adminRedirectFor(error, back); fail(errMsg(error)); }
  redirect(`/admin/batches/${data}`);
}

function done(id: string, err: unknown, msg: string): never {
  revalidatePath(`/admin/batches/${id}`);
  if (err) adminRedirectFor(err, `/admin/batches/${id}`);
  redirect(`/admin/batches/${id}?${new URLSearchParams(err ? { err: errMsg(err) } : { msg })}`);
}
export async function submitBatch(f: FormData) {
  const sb = await createClient(); const id = v(f, "id");
  const { data, error } = await sb.rpc("admin_batch_submit", { p_id: id, p_confirm: Number(v(f, "confirm")) });
  done(id, error, data === "awaiting_approval" ? "Sent for a second administrator's approval." : data === "scheduled" ? "Scheduled. It runs on the effective date." : "Done. See the results below.");
}
export async function approveBatch(f: FormData) {
  const sb = await createClient(); const id = v(f, "id");
  const { data, error } = await sb.rpc("admin_batch_approve", { p_id: id, p_confirm: Number(v(f, "confirm")) });
  done(id, error, data === "scheduled" ? "Approved and scheduled." : "Approved and applied. See the results below.");
}
export async function cancelBatch(f: FormData) {
  const sb = await createClient(); const id = v(f, "id");
  done(id, (await sb.rpc("admin_batch_cancel", { p_id: id })).error, "Cancelled. Nothing was changed.");
}
