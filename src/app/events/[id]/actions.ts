"use server";
import { guardRecord } from "@/lib/workspace-guard";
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
  await guardRecord("quote", String(f.get("quote") ?? ""));
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("approve_quote", { p_quote: v(f, "quote") }), "Quote approved. Production can now route staffing.");
}

export async function addPosition(f: FormData) {
  await guardRecord("event", String(f.get("event") ?? ""));
  const sb = await createClient();
  if (v(f, "position_id")) {
    done(v(f, "event"), await sb.rpc("create_position_request", {
      p_event: v(f, "event"), p_position_id: v(f, "position_id"), p_date: v(f, "date"), p_call: v(f, "call"),
      p_hours: Number(v(f, "hours") || 10), p_headcount: Number(v(f, "headcount") || 1), p_min_level: v(f, "min_level"),
      p_req_skills: f.getAll("req_skill").map(String), p_req_certs: f.getAll("req_cert").map(String),
      p_assignment_type: v(f, "assignment_type"), p_room: v(f, "room"), p_extra: v(f, "extra"),
    }), "Position added.");
  }
  done(v(f, "event"), await sb.rpc("create_staffing_request", {
    p_event: v(f, "event"), p_position: v(f, "position"), p_date: v(f, "date"), p_call: v(f, "call"),
    p_hours: Number(v(f, "hours") || 10), p_headcount: Number(v(f, "headcount") || 1),
  }), "Position added.");
}

export async function routeStaffing(f: FormData) {
  await guardRecord("staffing_request", String(f.get("request") ?? ""));
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("route_staffing", { p_request: v(f, "request"), p_labor_org: v(f, "labor") }), "Staffing routed to the labor company.");
}

export async function splitStaffing(f: FormData) {
  await guardRecord("staffing_request", String(f.get("request") ?? ""));
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("split_staffing", { p_request: v(f, "request"), p_labor_org: v(f, "labor"), p_count: Number(v(f, "count")) }), "Staffing sent.");
}

export async function releaseStaffing(f: FormData) {
  await guardRecord("staffing_request", String(f.get("request") ?? ""));
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("release_staffing", { p_request: v(f, "request"), p_count: Number(v(f, "count")), p_note: v(f, "note") }),
    v(f, "decline") === "1" ? "Request declined. Production has been told." : "Spots handed back.");
}

export async function sendOffer(f: FormData) {
  await guardRecord("staffing_request", String(f.get("request") ?? ""));
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("send_offer", { p_request: v(f, "request"), p_freelancer: v(f, "freelancer"), p_pay: Number(v(f, "pay")) }), "Booking offer sent.");
}

export async function postGig(f: FormData) {
  await guardRecord("staffing_request", String(f.get("request") ?? ""));
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("publish_gig", { p_request: v(f, "request"), p_rate: Number(v(f, "rate")), p_notes: v(f, "notes") }), "Gig posted. Freelancers can now apply.");
}

export async function uploadFile(f: FormData) {
  await guardRecord("event", String(f.get("event") ?? ""));
  const id = v(f, "event");
  const file = f.get("file");
  if (!(file instanceof File) || file.size === 0) done(id, { error: { message: "Choose a file to upload." } }, "");
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  const safe = file.name.replace(/[^\w.\- ]+/g, "_").slice(-120);
  const path = `${id}/${crypto.randomUUID()}-${safe}`;
  const up = await sb.storage.from("event-files").upload(path, file, { contentType: file.type || "application/octet-stream" });
  if (up.error) done(id, up, "");
  const sheetDate = v(f, "sheet_date") || null, sheetScope = v(f, "sheet_scope") || null;
  done(id, await sb.from("event_files").insert({ event_id: id, name: file.name, storage_path: path, uploaded_by: user?.id, sheet_date: sheetDate, sheet_scope: sheetScope }),
    sheetDate ? `Signed sheet uploaded: ${file.name}.` : `Uploaded ${file.name}.`);
}

export async function changeCall(f: FormData) {
  await guardRecord("offer", String(f.get("offer") ?? ""));
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("change_call", {
    p_offer: v(f, "offer"), p_call: v(f, "call"), p_hours: Number(v(f, "hours")), p_location: v(f, "location"), p_reason: v(f, "reason"),
  }), "Call change sent. The tech needs to confirm it.");
}

export async function reviewHours(f: FormData) {
  await guardRecord("offer", String(f.get("offer") ?? ""));
  const sb = await createClient();
  const approve = v(f, "approve") === "1";
  done(v(f, "event"), await sb.rpc("review_hours", { p_offer: v(f, "offer"), p_approve: approve, p_note: v(f, "note") }),
    approve ? "Worked hours approved." : "Correction requested.");
}

export async function assignLead(f: FormData) {
  await guardRecord("event", String(f.get("event") ?? ""));
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("assign_lead", { p_event: v(f, "event"), p_date: v(f, "date"), p_scope: v(f, "scope"), p_user: v(f, "user") }), "Lead assigned.");
}

export async function checkCrew(f: FormData) {
  await guardRecord("offer", String(f.get("offer") ?? ""));
  const sb = await createClient();
  const act = v(f, "act") === "out" ? "out" : "in";
  done(v(f, "event"), await sb.rpc("record_attendance", { p_offer: v(f, "offer"), p_action: act }), act === "in" ? "Checked in." : "Checked out.");
}

export async function fixAttendance(f: FormData) {
  await guardRecord("offer", String(f.get("offer") ?? ""));
  const sb = await createClient();
  const paper = v(f, "paper") === "1";
  done(v(f, "event"), await sb.rpc("correct_attendance", {
    p_offer: v(f, "offer"), p_in: v(f, "in") || null, p_out: v(f, "out") || null, p_reason: v(f, "reason"), p_paper: paper,
  }), paper ? "Paper sign-in times saved." : "Times corrected.");
}

export async function requestChange(f: FormData) {
  await guardRecord("event", String(f.get("event") ?? ""));
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("request_change", { p_event: v(f, "event"), p_title: v(f, "title"), p_details: v(f, "details") }), "Change requested. Production will prepare a revision.");
}

export async function proposeChange(f: FormData) {
  await guardRecord("change", String(f.get("change") ?? ""));
  const sb = await createClient();
  const lines = [0, 1, 2, 3].map((i) => ({ label: v(f, `label_${i}`), qty: Number(v(f, `qty_${i}`) || 0), rate: Number(v(f, `rate_${i}`) || 0) })).filter((l) => l.label);
  done(v(f, "event"), await sb.rpc("propose_change", {
    p_change: v(f, "change"), p_lines: lines, p_tax: Number(v(f, "tax") || 0), p_crew_need: v(f, "crew_need"), p_impact: v(f, "impact"), p_note: v(f, "note"),
  }), "Revision sent to the planner.");
}

export async function respondChange(f: FormData) {
  await guardRecord("change", String(f.get("change") ?? ""));
  const sb = await createClient();
  const act = v(f, "act");
  done(v(f, "event"), await sb.rpc("respond_change", { p_change: v(f, "change"), p_rev: Number(v(f, "rev")), p_action: act, p_note: v(f, "note") }),
    act === "approve" ? "Change approved." : act === "decline" ? "Change declined." : "Revisions requested.");
}

export async function addChangePosition(f: FormData) {
  await guardRecord("change", String(f.get("change") ?? ""));
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("add_change_position", {
    p_change: v(f, "change"), p_position: v(f, "position"), p_date: v(f, "date"), p_call: v(f, "call"), p_hours: Number(v(f, "hours") || 10), p_headcount: Number(v(f, "headcount") || 1),
  }), "Position added. Route it to labor to staff it.");
}

export async function editPosition(f: FormData) {
  await guardRecord("staffing_request", String(f.get("request") ?? ""));
  const sb = await createClient();
  done(v(f, "event"), await sb.rpc("update_position_request", {
    p_request: v(f, "request"), p_date: v(f, "date"), p_call: v(f, "call"), p_hours: Number(v(f, "hours")),
    p_headcount: Number(v(f, "headcount")), p_assignment_type: v(f, "assignment_type"), p_room: v(f, "room"), p_extra: v(f, "extra"),
  }), "Position updated.");
}
