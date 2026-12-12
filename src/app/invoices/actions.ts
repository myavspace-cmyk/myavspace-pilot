"use server";
import { guardPersonal, guardRecord } from "@/lib/workspace-guard";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function done(r: { error: unknown }, msg: string, path: string): never {
  revalidatePath(path);
  redirect(`${path}?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent(msg)}`}`);
}
export async function sendInvoice(f: FormData) {
  await guardPersonal();
  const sb = await createClient();
  const offers = f.getAll("offer").map(String).filter(Boolean);
  done(await sb.rpc("create_crew_invoice", { p_offers: offers, p_notes: v(f, "notes") }), "Invoice sent.", "/invoices");
}
export async function voidInvoice(f: FormData) {
  await guardPersonal();
  const sb = await createClient();
  done(await sb.rpc("set_crew_invoice", { p_invoice: v(f, "invoice"), p_status: "void", p_note: null }), "Invoice voided. Its shifts can be billed again.", "/invoices");
}
export async function markCrewPaid(f: FormData) {
  await guardRecord("crew_invoice_labor", String(f.get("invoice") ?? ""));
  const sb = await createClient();
  done(await sb.rpc("set_crew_invoice", { p_invoice: v(f, "invoice"), p_status: "paid", p_note: v(f, "note") }), "Recorded as paid.", "/billing");
}
