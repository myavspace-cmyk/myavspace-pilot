"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

const list = (v: FormDataEntryValue | null) => String(v ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

function done(error: unknown, msg: string, tab: string, anchor = ""): never {
  revalidatePath("/profile");
  const q = error ? `err=${encodeURIComponent(errMsg(error))}` : `msg=${encodeURIComponent(msg)}`;
  redirect(`/profile?tab=${tab}&${q}${anchor ? `#${anchor}` : ""}`);
}

// Header and professional information (name, phone, city and bio still go through the existing update_my_profile).
export async function saveBasics(f: FormData) {
  const sb = await createClient();
  const { data: cur } = await sb.from("profiles").select("full_name, phone, role_title, city, skills, bio").eq("id", (await sb.auth.getUser()).data.user?.id ?? "").maybeSingle();
  const pick = (k: string, fallback: string | null | undefined) => (f.has(k) ? str(f, k) : fallback ?? "");
  const { error } = await sb.rpc("update_my_profile", {
    p_full_name: pick("full_name", cur?.full_name), p_phone: pick("phone", cur?.phone), p_role_title: pick("role_title", cur?.role_title),
    p_city: pick("city", cur?.city), p_skills: (cur?.skills ?? []).join(", "), p_bio: pick("bio", cur?.bio),
  });
  if (error) done(error, "", str(f, "tab") || "overview");
  const p: Record<string, unknown> = {};
  for (const k of ["state", "years_experience", "website", "travel_ready", "travel_radius_mi", "day_rate", "hourly_rate", "availability_status"]) if (f.has(k)) p[k] = str(f, k);
  if (f.has("work_authorized")) p.work_authorized = str(f, "work_authorized");
  if (f.has("languages")) p.languages = list(f.get("languages"));
  if (f.has("service_areas")) p.service_areas = list(f.get("service_areas"));
  if (f.has("weekdays_field")) p.avail_weekdays = f.getAll("weekday").map(String);
  if (f.has("shifts_field")) p.pref_shifts = f.getAll("shift").map(String);
  const r = Object.keys(p).length ? await sb.rpc("pro_update", { p }) : { error: null };
  done(r.error, "Profile saved.", str(f, "tab") || "overview");
}

export async function setAvailabilityStatus(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("pro_update", { p: { availability_status: str(f, "status") } });
  done(error, "Availability updated.", str(f, "tab") || "overview");
}

// Called from the browser after a direct upload to the profile-media bucket.
export async function setMedia(kind: "avatar" | "cover" | "resume", path: string | null, pos: string | null, name?: string | null) {
  const sb = await createClient();
  const { error } = await sb.rpc("pro_set_media", { p_kind: kind, p_path: path, p_pos: pos, p_name: name ?? null });
  revalidatePath("/profile");
  return error ? errMsg(error) : null;
}

export async function savePrivacy(f: FormData) {
  const sb = await createClient();
  const p: Record<string, unknown> = { visibility: str(f, "visibility") };
  for (const k of ["email", "phone", "rates", "availability", "experience", "portfolio", "reviews"]) p[k] = f.get(k) === "on";
  const { error } = await sb.rpc("pro_set_privacy", { p });
  const disc = !error && f.get("disc_field") ? await sb.rpc("set_discoverable", { p_on: f.get("discoverable") === "on" }) : null;
  done(error ?? disc?.error, "Privacy settings saved.", "overview");
}

export async function saveSlug(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("pro_set_slug", { p_slug: str(f, "slug") });
  done(error, "Profile link updated.", "overview");
}

export async function saveExperience(f: FormData) {
  const sb = await createClient();
  const id = str(f, "id") || null;
  const { error } = await sb.rpc("pro_experience_save", { p_id: id, p: {
    kind: str(f, "kind"), title: str(f, "title"), company: str(f, "company"), location: str(f, "location"),
    start_on: str(f, "start_on") ? `${str(f, "start_on")}-01` : "", end_on: str(f, "end_on") ? `${str(f, "end_on")}-01` : "",
    current: f.get("current") === "on", description: str(f, "description") } });
  done(error, id ? "Experience updated." : "Experience added.", "experience");
}

export async function deleteExperience(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("pro_experience_delete", { p_id: str(f, "id") });
  done(error, "Experience removed.", "experience");
}

export async function savePortfolio(f: FormData) {
  const sb = await createClient();
  const id = str(f, "id") || null;
  const p: Record<string, unknown> = {
    title: str(f, "title"), description: str(f, "description"), category: str(f, "category"), positions: list(f.get("positions")),
    equipment: str(f, "equipment"), project_on: str(f, "project_on"), client: str(f, "client"), hide_client: f.get("show_client") !== "on",
    link_url: str(f, "link_url") };
  if (f.has("media_path") && (str(f, "media_changed") === "1" || !id)) { p.media_path = str(f, "media_path"); p.media_kind = str(f, "media_kind"); }
  const { error } = await sb.rpc("pro_portfolio_save", { p_id: id, p });
  done(error, id ? "Project updated." : "Project added.", "portfolio");
}

export async function portfolioAction(f: FormData) {
  const sb = await createClient();
  const a = str(f, "action");
  const { error } = await sb.rpc("pro_portfolio_action", { p_id: str(f, "id"), p_action: a });
  done(error, a === "delete" ? "Project deleted." : "Portfolio updated.", "portfolio");
}

export async function markDates(f: FormData) {
  const sb = await createClient();
  const { data, error } = await sb.rpc("pro_avail_set", { p_from: str(f, "from") || null, p_to: str(f, "to") || null, p_kind: str(f, "kind"), p_note: str(f, "note") });
  done(error, str(f, "kind") === "clear" ? `Cleared ${data ?? 0} day${data === 1 ? "" : "s"}.` : `Marked ${data ?? 0} day${data === 1 ? "" : "s"}.`, "availability");
}

// Crew review from the show recap (production company or labor provider).
export async function saveCrewReview(f: FormData) {
  const sb = await createClient();
  const ev = str(f, "event");
  const p: Record<string, unknown> = { comment: str(f, "comment") };
  for (const k of ["technical", "professionalism", "punctuality", "communication", "teamwork", "reliability"]) p[k] = str(f, k);
  const { error } = await sb.rpc("crew_review_save", { p_offer: str(f, "offer"), p });
  revalidatePath(`/events/${ev}/recap`);
  redirect(`/events/${ev}/recap?${error ? `err=${encodeURIComponent(errMsg(error))}` : "msg=Review saved."}#crew-reviews`);
}
