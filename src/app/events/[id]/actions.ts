"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

function done(id: string, r: { error: unknown } | null, msg: string): never {
  revalidatePath(`/events/${id}`);
  const q = r?.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent(msg)}`;
  redirect(`/events/${id}?${q}`);
}
const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function approveQuote(f: FormData) {
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("approve_quote", { p_quote: v(f, "quote") }), "Quote approved. Production can now route staffing.");
}

export async function addPosition(f: FormData) {
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("create_staffing_request", {
    p_event: v(f, "event"), p_position: v(f, "position"), p_date: v(f, "date"), p_call: v(f, "call"),
    p_hours: Number(v(f, "hours") || 10), p_headcount: Number(v(f, "headcount") || 1),
  }), "Position added.");
}

export async function routeStaffing(f: FormData) {
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("route_staffing", { p_request: v(f, "request"), p_labor_org: v(f, "labor") }), "Staffing routed to the labor company.");
}

export async function sendOffer(f: FormData) {
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("send_offer", { p_request: v(f, "request"), p_freelancer: v(f, "freelancer"), p_pay: Number(v(f, "pay")) }), "Booking offer sent.");
}

export async function uploadFile(f: FormData) {
  const id = v(f, "event");
  const file = f.get("file");
  if (!(file instanceof File) || file.size === 0) done(id, { error: { message: "Choose a file to upload." } }, "");
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  const safe = file.name.replace(/[^\w.\- ]+/g, "_").slice(-120);
  const path = `${id}/${crypto.randomUUID()}-${safe}`;
  const up = await sb.storage.from("event-files").upload(path, file, { contentType: file.type || "application/octet-stream" });
  if (up.error) done(id, up, "");
  done(id, await sb.from("event_files").insert({ event_id: id, name: file.name, storage_path: path, uploaded_by: user?.id }), `Uploaded ${file.name}.`);
}

export async function changeCall(f: FormData) {
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("change_call", {
    p_offer: v(f, "offer"), p_call: v(f, "call"), p_hours: Number(v(f, "hours")), p_location: v(f, "location"), p_reason: v(f, "reason"),
  }), "Call change sent. The tech needs to confirm it.");
}

export async function reviewHours(f: FormData) {
  const sb = await createClient();
  const approve = v(f, "approve") === "1";
  done(v(f, "event"), await sb.rpc("review_hours", { p_offer: v(f, "offer"), p_approve: approve, p_note: v(f, "note") }),
    approve ? "Worked hours approved." : "Correction requested.");
}
