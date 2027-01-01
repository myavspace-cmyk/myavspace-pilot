"use server";
// Freelancer invoices to companies outside MyAVSpace (switch "outside_invoices"). The database checks who may do what
// (freelancers only, own clients and invoices only), validates every line and works out the totals.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { featureOn } from "@/lib/flags";

const UUID = /^[0-9a-f-]{36}$/i;
const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const back = (path: string, r: { error: unknown } | null, msg: string): never => {
  revalidatePath("/invoices");
  redirect(`${path}${path.includes("?") ? "&" : "?"}${r?.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent(msg)}`}`);
};

export async function saveOutsideInvoice(f: FormData) {
  if (!featureOn("outside_invoices")) redirect("/invoices");
  const sb = await createClient();
  const id = UUID.test(v(f, "id")) ? v(f, "id") : null;
  const here = `/invoices/outside/${id ?? "new"}`;
  let client = v(f, "client");
  if (client === "new") {
    const c = await sb.rpc("outside_client_save", { p_id: null, p_name: v(f, "new_name").slice(0, 200), p_email: v(f, "new_email").slice(0, 300), p_address: v(f, "new_address").slice(0, 500) });
    if (c.error) back(here, c, "");
    client = String(c.data);
  }
  if (!UUID.test(client)) back(here, { error: { message: "Pick a client, or add a new one" } }, "");
  let lines: unknown = [];
  try { lines = JSON.parse(v(f, "lines") || "[]"); } catch { back(here, { error: { message: "Couldn't read the lines. Try again." } }, ""); }
  const tax = Number(v(f, "tax") || 0);
  const r = await sb.rpc("outside_invoice_save", { p_id: id, p_client: client, p_lines: lines, p_tax: Number.isFinite(tax) ? tax : 0,
    p_due: /^\d{4}-\d{2}-\d{2}$/.test(v(f, "due")) ? v(f, "due") : null, p_notes: v(f, "notes").slice(0, 1200) });
  if (r.error) back(here, r, "");
  const saved = String(r.data);
  if (v(f, "intent") === "send") {
    const s = await sb.rpc("outside_invoice_set", { p_id: saved, p_status: "sent", p_note: null });
    if (s.error) back(`/invoices/outside/${saved}`, s, "");
    back(`/invoices/print/outside/${saved}`, null, "Invoice marked sent. Email it below, or download the PDF.");
  }
  back(`/invoices/outside/${saved}`, null, "Draft saved.");
}

export async function setOutsideInvoice(f: FormData) {
  if (!featureOn("outside_invoices")) redirect("/invoices");
  const id = v(f, "id"), status = v(f, "status");
  if (!UUID.test(id) || !["sent", "paid", "void", "delete"].includes(status)) redirect("/invoices");
  const sb = await createClient();
  const r = await sb.rpc("outside_invoice_set", { p_id: id, p_status: status, p_note: v(f, "note").slice(0, 200) || null });
  const msg = { sent: "Marked open again.", paid: "Recorded as paid.", void: "Invoice voided.", delete: "Draft deleted." }[status]!;
  if (status === "delete" && !r.error) back("/invoices#outside", null, msg);
  back(`/invoices/print/outside/${id}`, r, msg);
}
