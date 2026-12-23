"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { guardRecord, guardWorkspaceOrg } from "@/lib/workspace-guard";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function done(f: FormData, r: { error: unknown } | null, msg: string, err?: string): never {
  revalidatePath("/rentals"); revalidatePath("/warehouse");
  const ev = v(f, "event"); if (ev) { revalidatePath(`/events/${ev}/gear`); }
  const tab = v(f, "tab") === "received" ? "tab=received&" : "";
  if (err) redirect(`/rentals?${ev && v(f, "back") === "new" ? `event=${ev}&` : tab}err=${encodeURIComponent(err)}`);
  if (r?.error) redirect(`/rentals?${ev && v(f, "back") === "new" ? `event=${ev}&` : tab}err=${encodeURIComponent(errMsg(r.error))}`);
  redirect(`/rentals?${tab}msg=${encodeURIComponent(msg)}`);
}

export async function createRequest(f: FormData) {
  await guardRecord("rental_request_event", v(f, "event"));
  const sb = await createClient();
  const rows = Math.min(Math.max(Number(v(f, "rows")) || 0, 0), 60);
  const lines: { item_id?: string; label: string; qty: number }[] = [];
  for (let i = 0; i < rows; i++) {
    if (v(f, `item_${i}`) && f.get(`inc_${i}`) !== "on") continue; // shortage row left unticked
    const qty = Math.floor(Number(v(f, `qty_${i}`)));
    const label = v(f, `label_${i}`);
    if (!label || !Number.isFinite(qty) || qty <= 0) continue;
    lines.push({ ...(v(f, `item_${i}`) ? { item_id: v(f, `item_${i}`) } : {}), label, qty });
  }
  const vendors = f.getAll("vendor").map(String).filter(Boolean);
  if (lines.length === 0) done(f, null, "", "Add at least one item with a quantity.");
  if (vendors.length === 0) done(f, null, "", "Pick at least one rental company.");
  done(f, await sb.rpc("create_rental_request", { p_event: v(f, "event"), p_lines: lines, p_vendors: vendors, p_note: v(f, "note") }),
    `Rental request sent to ${vendors.length} compan${vendors.length === 1 ? "y" : "ies"}.`);
}

export async function respond(f: FormData) {
  await guardRecord("rental_offer_vendor", v(f, "offer"));
  const sb = await createClient();
  const decline = v(f, "decline") === "1";
  done(f, await sb.rpc("respond_rental_offer", { p_offer: v(f, "offer"), p_total: Number(v(f, "total") || 0), p_note: v(f, "note"), p_decline: decline, p_reason: v(f, "reason") }),
    decline ? "Request declined." : "Quote sent.");
}

export async function accept(f: FormData) {
  await guardRecord("rental_offer_renter", v(f, "offer"));
  const sb = await createClient();
  done(f, await sb.rpc("accept_rental_offer", { p_offer: v(f, "offer") }), "Rental booked. The gear now counts toward the show.");
}

export async function withdraw(f: FormData) {
  await guardRecord("rental_offer_renter", v(f, "offer"));
  const sb = await createClient();
  done(f, await sb.rpc("withdraw_rental_offer", { p_offer: v(f, "offer") }), "Request withdrawn from that company.");
}

export async function cancelRequest(f: FormData) {
  await guardRecord("rental_request", v(f, "req"));
  const sb = await createClient();
  if (f.get("confirm") !== "on") done(f, null, "", "Tick the box to confirm.");
  done(f, await sb.rpc("cancel_rental_request", { p_req: v(f, "req") }), "Rental request closed.");
}

export async function delivered(f: FormData) {
  await guardRecord("rental_offer_vendor", v(f, "offer"));
  const sb = await createClient();
  done(f, await sb.rpc("mark_rental_delivered", { p_offer: v(f, "offer") }), "Marked as delivered.");
}

export async function returned(f: FormData) {
  await guardRecord("rental_offer_vendor", v(f, "offer"));
  const sb = await createClient();
  done(f, await sb.rpc("mark_rental_returned", { p_offer: v(f, "offer") }), "Marked as returned.");
}

export async function saveRentals(f: FormData) {
  await guardWorkspaceOrg(String(f.get("org") ?? ""));
  const sb = await createClient();
  const on = f.get("on") === "on";
  done(f, await sb.rpc("set_org_rentals", { p_org: v(f, "org"), p_on: on, p_note: v(f, "note") }),
    on ? "Your company now takes rental requests." : "Your company no longer takes rental requests.");
}
