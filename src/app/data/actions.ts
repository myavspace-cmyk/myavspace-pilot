"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { featureOn } from "@/lib/flags";
import { errMsg } from "@/lib/session";
import { isUuid, ruleProblem } from "@/lib/job-costing";

// Office actions for job costing (/data). Every check that matters is in the database functions; this only shapes input.
const val = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string): number | null => { const s = val(f, k); if (!s) return null; const n = Number(s); if (!isFinite(n)) throw new Error("Enter numbers only."); return n; };
const id = (f: FormData, k: string, optional = false) => { const s = val(f, k); if (!s && optional) return null; if (!isUuid(s)) throw new Error("Invalid selection."); return s; };

export async function jobAction(f: FormData) {
  if (!featureOn("job_costing")) redirect("/");
  const op = val(f, "op");
  const event = val(f, "event");
  const back = val(f, "back") === "settings" ? "/data/settings" : isUuid(event) ? `/data/${event}` : "/data";
  let error = "", done = "Saved.";
  try {
    const sb = await createClient();
    const org = id(f, "org");
    let r: { error: unknown };
    switch (op) {
      case "settings": {
        const rule = { ot1_after: num(f, "ot1_after"), ot1_mult: num(f, "ot1_mult") ?? 1.5, ot2_after: num(f, "ot2_after"), ot2_mult: num(f, "ot2_mult") };
        const p = ruleProblem(rule); if (p) throw new Error(p);
        const mode = val(f, "mode") === "admins_and_listed" ? "admins_and_listed" : "admins";
        r = await sb.rpc("job_settings_save", { p_org: org, p_ot1_after: rule.ot1_after, p_ot1_mult: rule.ot1_mult, p_ot2_after: rule.ot2_after, p_ot2_mult: rule.ot2_mult, p_mode: mode });
        done = "Overtime rule and approvers saved."; break;
      }
      case "approver":
        r = await sb.rpc("job_approver_set", { p_org: org, p_user: id(f, "user"), p_on: val(f, "on") === "1" });
        done = val(f, "on") === "1" ? "Approver added." : "Approver removed."; break;
      case "rate":
        r = await sb.rpc("cost_rate_save", { p_org: org, p_id: id(f, "id", true), p_position: val(f, "position"), p_hourly: num(f, "hourly"), p_day: num(f, "day"), p_min: num(f, "min") });
        done = "Pay rate saved."; break;
      case "rate_remove":
        r = await sb.rpc("cost_rate_remove", { p_org: org, p_id: id(f, "id") }); done = "Pay rate removed."; break;
      case "line":
        r = await sb.rpc("job_cost_line_save", { p_org: org, p_event: id(f, "event"), p_category: val(f, "category"), p_kind: val(f, "kind") === "budget" ? "budget" : "actual",
          p_description: val(f, "description"), p_qty: num(f, "qty") ?? 1, p_unit_cost: num(f, "unit_cost") });
        done = "Cost added."; break;
      case "line_remove":
        r = await sb.rpc("job_cost_line_remove", { p_org: org, p_id: id(f, "id") }); done = "Cost removed."; break;
      case "subrental":
        r = await sb.rpc("job_subrental_save", { p_org: org, p_event: id(f, "event"), p_id: id(f, "id", true), p_vendor: val(f, "vendor"), p_items: val(f, "items"),
          p_cost: num(f, "cost"), p_po: val(f, "po"), p_out: val(f, "out") || null, p_return: val(f, "return") || null, p_status: val(f, "status") || null });
        done = "Sub-rental saved."; break;
      case "decide": {
        const approve = val(f, "answer") === "approve";
        r = await sb.rpc("job_addon_decide", { p_id: id(f, "id"), p_approve: approve, p_unit_price: approve ? num(f, "price") : null, p_reason: val(f, "reason") });
        done = approve ? "Add-on approved." : "Add-on declined."; break;
      }
      case "bill":
        r = await sb.rpc("job_addons_bill", { p_org: org, p_event: id(f, "event") });
        done = "Approved add-ons added to the invoice draft. Review it under Money before sending."; break;
      default: throw new Error("Unknown action.");
    }
    if (r.error) error = errMsg(r.error);
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e && String(e.digest).startsWith("NEXT_REDIRECT")) throw e;
    error = e instanceof Error ? e.message : "The action could not be completed.";
  }
  revalidatePath(back); revalidatePath("/data");
  redirect(back + "?" + new URLSearchParams(error ? { err: error } : { msg: done }));
}
