"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { financeWriteDenied } from "@/lib/finance-access";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function done(id: string, r: { error: unknown } | null, msg: string): never {
  revalidatePath(`/events/${id}/money`); revalidatePath(`/events/${id}`);
  redirect(`/events/${id}/money?${r?.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent(msg)}`}`);
}
const lines = (f: FormData) => Array.from({ length: 8 }, (_, i) => ({ label: v(f, `label_${i}`), qty: Number(v(f, `qty_${i}`) || 0), rate: Number(v(f, `rate_${i}`) || 0) })).filter((l) => l.label);

async function denied(sb: Awaited<ReturnType<typeof createClient>>, f: FormData) {
  const why = await financeWriteDenied(sb, v(f, "event"));
  if (why) done(v(f, "event"), { error: { message: why } }, "");
}
export async function saveQuote(f: FormData) {
  const sb = await createClient(); const send = v(f, "send") === "1";
  await denied(sb, f);
  done(v(f, "event"), await sb.rpc("save_quote", {
    p_event: v(f, "event"), p_quote: v(f, "quote") || null, p_title: v(f, "title"), p_lines: lines(f), p_tax: Number(v(f, "tax") || 0),
    p_valid: v(f, "valid") || null, p_notes: v(f, "notes"), p_send: send,
  }), send ? "Quote sent to the planner." : "Draft saved. The planner can't see it yet.");
}
export async function answerQuote(f: FormData) {
  const sb = await createClient(); const ok = v(f, "act") === "approve";
  done(v(f, "event"), ok ? await sb.rpc("approve_quote_rev", { p_quote: v(f, "quote"), p_rev: Number(v(f, "rev")) })
    : await sb.rpc("request_quote_changes", { p_quote: v(f, "quote"), p_rev: Number(v(f, "rev")), p_note: v(f, "note") }),
    ok ? "Quote approved. Production can now route staffing." : "Changes requested.");
}
export async function saveInvoice(f: FormData) {
  const sb = await createClient(); const send = v(f, "send") === "1";
  await denied(sb, f);
  done(v(f, "event"), await sb.rpc("save_invoice", {
    p_event: v(f, "event"), p_invoice: v(f, "invoice") || null, p_kind: v(f, "kind"), p_lines: lines(f), p_tax: Number(v(f, "tax") || 0),
    p_due: v(f, "due") || null, p_notes: v(f, "notes"), p_send: send,
  }), send ? "Invoice sent to the planner." : "Invoice draft saved.");
}
export async function invoiceStatus(f: FormData) {
  const sb = await createClient(); const st = v(f, "status");
  await denied(sb, f);
  done(v(f, "event"), await sb.rpc("set_invoice_status", { p_invoice: v(f, "invoice"), p_status: st, p_note: v(f, "note") }),
    st === "paid" ? "Recorded as paid." : "Invoice voided.");
}
