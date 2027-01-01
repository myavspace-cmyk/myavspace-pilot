"use server";
// Email an invoice to one address, or turn a sent link off. Behind the "invoice_email" switch; the database decides
// who may send (only the side that sent the invoice), checks the address and applies the limits.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { KINDS } from "@/lib/invoice-doc";

const UUID = /^[0-9a-f-]{36}$/i;
const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function emailInvoice(f: FormData) {
  const kind = v(f, "kind"), id = v(f, "id");
  if (!featureOn("invoice_email") || !(KINDS as readonly string[]).includes(kind) || !UUID.test(id)) redirect("/invoices");
  const path = `/invoices/print/${kind}/${id}`;
  const sb = await createClient();
  const r = await sb.rpc("invoice_share_send", { p_kind: kind, p_id: id, p_to: v(f, "to").slice(0, 300) });
  revalidatePath(path);
  redirect(`${path}?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent(`Emailed to ${(r.data as { to?: string } | null)?.to ?? "them"}.`)}`}#email`);
}

export async function stopInvoiceLink(f: FormData) {
  const kind = v(f, "kind"), id = v(f, "id"), share = v(f, "share");
  if (!featureOn("invoice_email") || !(KINDS as readonly string[]).includes(kind) || !UUID.test(id) || !UUID.test(share)) redirect("/invoices");
  const path = `/invoices/print/${kind}/${id}`;
  const sb = await createClient();
  const r = await sb.rpc("invoice_share_revoke", { p_share: share });
  revalidatePath(path);
  redirect(`${path}?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : "msg=Link turned off."}#email`);
}
