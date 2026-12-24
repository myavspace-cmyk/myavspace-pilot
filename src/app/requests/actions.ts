"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { orgFinanceAccess } from "@/lib/finance-access";
import { awardArgs } from "@/lib/quote-award";
import { validZone } from "@/lib/time-zones";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function done(r: { error: unknown }, msg: string, to = "/requests"): never {
  revalidatePath("/requests");
  if (r.error) redirect(`/requests?err=${encodeURIComponent(errMsg(r.error))}`);
  redirect(`${to}${to.includes("?") ? "&" : "?"}msg=${encodeURIComponent(msg)}`);
}

export async function answerRequest(f: FormData) {
  const sb = await createClient();
  const { data: qr } = await sb.from("quote_requests").select("production_org").eq("id", v(f, "req")).maybeSingle();
  if (!qr || !(await orgFinanceAccess(sb, (qr as { production_org: string }).production_org)).write)
    done({ error: { message: "Quote requests are handled by your company's office staff." } }, "");
  const decline = v(f, "decline") === "1";
  done(await sb.rpc("respond_quote_request", { p_req: v(f, "req"), p_total: Number(v(f, "total") || 0), p_scope: v(f, "scope"), p_decline: decline, p_reason: v(f, "reason") }),
    decline ? "Request declined." : "Quote sent to the planner.");
}
export async function withdrawRequest(f: FormData) {
  const sb = await createClient();
  done(await sb.rpc("withdraw_quote_request", { p_req: v(f, "req") }), "Request withdrawn.");
}
export async function closeBrief(f: FormData) {
  const sb = await createClient();
  done(await sb.rpc("close_brief", { p_brief: v(f, "brief") }), "Request closed.");
}
export async function selectQuote(f: FormData) {
  const sb = await createClient();
  const args = awardArgs(v(f, "req"), String(f.get("time_zone") ?? ""), f.has("time_zone"), validZone);
  if (!args.ok) done({ error: { message: "Choose the venue's time zone." } }, "");
  const r = await sb.rpc("select_quote_request", args.value);
  if (r.error) done(r, "");
  revalidatePath("/");
  redirect(`/events/${r.data}?msg=${encodeURIComponent("Company selected. Your show is set up with their quote approved.")}`);
}
export async function saveListing(f: FormData) {
  const sb = await createClient();
  done(await sb.rpc("set_org_listing", { p_org: v(f, "org"), p_listed: f.get("listed") === "on", p_services: f.getAll("service").map(String), p_coverage: v(f, "coverage"), p_blurb: v(f, "blurb") }),
    "Directory listing saved.");
}
