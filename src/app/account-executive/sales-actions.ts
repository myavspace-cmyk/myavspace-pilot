"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { featureOn } from "@/lib/flags";
import { adminRedirectFor } from "@/lib/admin";
import { errMsg } from "@/lib/session";
import { uuid, quoteLines, percentBps } from "@/lib/sales";

const val = (f: FormData, key: string) => String(f.get(key) ?? "").trim();
function id(f: FormData, key: string, optional = false): string | null {
  const s = val(f, key);
  if (!s && optional) return null;
  if (!uuid(s)) throw new Error("Invalid selection.");
  return s;
}
export async function salesAction(f: FormData) {
  if (!featureOn("account_executives")) redirect("/");
  const op = val(f, "op");
  const org = val(f, "org");
  const admin = ["rate","adjust","transfer"].includes(op);
  const client = op === "decide";
  const path = admin ? "/admin/commissions" : client ? "/sales-quotes" : "/account-executive/sales";
  let error = "";
  try {
    const sb = await createClient();
    let result: { error: { message: string } | null };
    switch (op) {
      case "claim":
        result = await sb.rpc("sales_claim", { p_org: id(f,"org") }); break;
      case "deal":
        result = await sb.rpc("sales_deal_save", { p_org: id(f,"org"), p_id: id(f,"id",true),
          p_name: val(f,"name"), p_stage: val(f,"stage"), p_amount: val(f,"amount"),
          p_close: val(f,"close") || null, p_follow: val(f,"follow") || null, p_notes: val(f,"notes") }); break;
      case "quote":
        result = await sb.rpc("sales_quote_save", { p_org: id(f,"org"), p_id: id(f,"id",true),
          p_title: val(f,"title"), p_items: quoteLines(val(f,"lines")), p_until: val(f,"until") }); break;
      case "publish":
        result = await sb.rpc("sales_quote_publish", { p_org: id(f,"org"), p_id: id(f,"id") }); break;
      case "void":
        result = await sb.rpc("sales_quote_void", { p_org: id(f,"org"), p_id: id(f,"id") }); break;
      case "draft":
        result = await sb.rpc("sales_outreach_save", { p_org: id(f,"org"), p_id: id(f,"id",true),
          p_recipient: id(f,"recipient"), p_subject: val(f,"subject"), p_body: val(f,"body"), p_quote: id(f,"quote",true) }); break;
      case "send":
        result = await sb.rpc("sales_outreach_send", { p_org: id(f,"org"), p_id: id(f,"id") }); break;
      case "decide":
        if (!["yes","no"].includes(val(f,"answer"))) throw new Error("Invalid response.");
        result = await sb.rpc("sales_quote_decide", { p_id: id(f,"id"), p_accept: val(f,"answer")==="yes" }); break;
      case "rate":
        result = await sb.rpc("sales_admin_rate", { p_bps: percentBps(val(f,"rate")) }); break;
      case "adjust":
        result = await sb.rpc("sales_admin_adjust", { p_deal: id(f,"id"), p_bps: percentBps(val(f,"rate")), p_reason: val(f,"reason") }); break;
      case "transfer":
        result = await sb.rpc("sales_admin_transfer", { p_org: id(f,"org"), p_owner: id(f,"owner"), p_reason: val(f,"reason") }); break;
      default: throw new Error("Unknown action.");
    }
    if (result.error) {
      if (admin) adminRedirectFor(result.error, path);
      error = errMsg(result.error);
    }
  } catch (e) {
    // Next redirects are thrown and must reach the framework.
    if (e && typeof e === "object" && "digest" in e && String(e.digest).startsWith("NEXT_REDIRECT")) throw e;
    error = e instanceof Error ? e.message : "The action could not be completed.";
  }
  revalidatePath(path);
  revalidatePath("/sales-quotes");
  const q = new URLSearchParams(error ? { err: error } : { msg: op === "send" ? "Email queued. Check delivery status below." : "Saved successfully." });
  if (!admin && !client && uuid(org)) q.set("org",org);
  redirect(path + "?" + q);
}
