"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { guardRecord, guardWorkspaceOrg } from "@/lib/workspace-guard";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const back = (path: string, r: { error: unknown } | null, msg: string, err?: string): never => {
  revalidatePath(path); revalidatePath("/billing");
  const e = err ?? (r?.error ? errMsg(r.error) : null);
  redirect(`${path}?${e ? `err=${encodeURIComponent(e)}` : `msg=${encodeURIComponent(msg)}`}`);
};

export async function saveBillRate(f: FormData) {
  await guardWorkspaceOrg(String(f.get("org") ?? ""));
  const sb = await createClient();
  const rate = v(f, "rate");
  back("/billing", await sb.rpc("set_bill_rate", { p_org: v(f, "org"), p_position: v(f, "position"), p_rate: rate ? Number(rate) : 0, p_min: v(f, "min") ? Number(v(f, "min")) : null }),
    rate ? "Bill rate saved." : "Position taken off the rate card.");
}

export async function sendLaborInvoice(f: FormData) {
  await guardWorkspaceOrg(v(f, "labor"));
  const sb = await createClient();
  const ev = v(f, "event");
  const path = `/events/${ev}/bill`;
  const lines = f.getAll("offer").map(String).filter(Boolean).map((id) => ({ offer_id: id, rate: v(f, `rate_${id}`) }));
  if (lines.length === 0) back(path, null, "", "Tick the shifts to bill.");
  const extra = [0, 1, 2].map((i) => ({ label: v(f, `xl_${i}`), amount: v(f, `xa_${i}`) })).filter((x) => x.label || x.amount);
  const due = v(f, "due");
  const r = await sb.rpc("create_labor_invoice", { p_event: ev, p_labor: v(f, "labor"), p_lines: lines, p_extra: extra, p_notes: v(f, "notes"), p_due: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null });
  revalidatePath(`/events/${ev}`);
  back(path, r, "Invoice sent to the production company.");
}

export async function voidLaborInvoice(f: FormData) {
  await guardRecord("labor_invoice_labor", v(f, "invoice"));
  const sb = await createClient();
  const path = v(f, "back") || "/billing";
  back(path, await sb.rpc("set_labor_invoice", { p_invoice: v(f, "invoice"), p_status: "void", p_note: null }), "Invoice voided. Its shifts can be billed again.");
}

export async function payLaborInvoice(f: FormData) {
  await guardRecord("labor_invoice_production", v(f, "invoice"));
  const sb = await createClient();
  back("/billing", await sb.rpc("set_labor_invoice", { p_invoice: v(f, "invoice"), p_status: "paid", p_note: v(f, "note") }), "Recorded as paid.");
}
