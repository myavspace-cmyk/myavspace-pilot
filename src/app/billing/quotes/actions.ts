"use server";
// Client quotes and invoices. The database checks that the caller is an admin of that company, validates every line and
// works out the totals; nothing sent from the browser is trusted.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

const UUID = /^[0-9a-f-]{36}$/i;
const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const go = (path: string, error: unknown, msg: string): never => {
  revalidatePath("/billing/quotes");
  redirect(`${path}${path.includes("?") ? "&" : "?"}${error ? `err=${encodeURIComponent(errMsg(error))}` : `msg=${encodeURIComponent(msg)}`}`);
};

/** Returns an error instead of redirecting, so the editor keeps everything that was typed. */
export async function saveDoc(id: string | null, org: string, kind: string, doc: unknown, finish: boolean): Promise<{ err: string; id?: string }> {
  const sb = await createClient();
  const r = await sb.rpc("client_doc_save", { p_id: id, p_org: org, p_kind: kind, p_doc: doc });
  if (r.error) return { err: errMsg(r.error) };
  const saved = String(r.data);
  if (finish) {
    const s = await sb.rpc("client_doc_set", { p_id: saved, p_status: "sent" });
    if (s.error) return { err: errMsg(s.error), id: saved };
  }
  revalidatePath("/billing/quotes");
  redirect(finish ? `/billing/quotes/print/${saved}?msg=${encodeURIComponent("Ready. Download the PDF and send it to your client.")}` : `/billing/quotes/${saved}?msg=${encodeURIComponent("Draft saved.")}`);
}

export async function setDoc(f: FormData) {
  const id = v(f, "id"), status = v(f, "status");
  if (!UUID.test(id)) redirect("/billing/quotes");
  const sb = await createClient();
  const { error } = await sb.rpc("client_doc_set", { p_id: id, p_status: status });
  const msg: Record<string, string> = { sent: "Marked open.", draft: "Back to a draft. Make your changes, then finish it again.", accepted: "Marked accepted.", paid: "Recorded as paid.", void: "Voided.", remove: "Draft deleted." };
  if (!error && status === "remove") go("/billing/quotes", null, msg.remove);
  go(!error && status === "draft" ? `/billing/quotes/${id}` : `/billing/quotes/print/${id}`, error, msg[status] ?? "Updated.");
}

export async function copyDoc(f: FormData) {
  const id = v(f, "id"), kind = v(f, "kind");
  if (!UUID.test(id)) redirect("/billing/quotes");
  const sb = await createClient();
  const { data, error } = await sb.rpc("client_doc_copy", { p_id: id, p_kind: kind });
  go(error ? `/billing/quotes/print/${id}` : `/billing/quotes/${data}`, error, kind === "invoice" ? "Invoice draft made. Check the hours and add any deposit received." : "Copied to a new draft.");
}

export async function saveDocSettings(f: FormData) {
  const org = v(f, "org");
  const sb = await createClient();
  const info = Object.fromEntries(["color", "tagline", "contact", "fee_label", "fee_pct", "deposit_pct", "terms_days", "scope_notes", "deposit_pay", "final_pay", "footer"].map((k) => [k, v(f, k)]));
  const { error } = await sb.rpc("client_doc_settings_save", { p_org: org, p_info: info });
  go(`/billing/quotes/settings?org=${encodeURIComponent(org)}`, error, "Settings saved. New documents use them.");
}
