"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isUuid, planError, planFileError } from "@/lib/floor-plans";
import { guardRecord } from "@/lib/workspace-guard";

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };

// Step 1: reserve. The database checks the flag, the caller's rights in that room, type and size, and picks the path.
export async function reservePlan(event: string, room: string, title: string, mime: string, bytes: number): Promise<R<{ plan: string; path: string }>> {
  if (!isUuid(event) || !isUuid(room)) return { ok: false, error: "Room not found." };
  const bad = planFileError({ type: mime, size: bytes }, title); if (bad) return { ok: false, error: bad };
  await guardRecord("event", event);
  const sb = await createClient();
  const { data, error } = await sb.rpc("room_plan_reserve", { p_event: event, p_room: room, p_title: title.trim(), p_mime: mime, p_bytes: bytes });
  const row = (Array.isArray(data) ? data[0] : data) as { plan_id?: string; path?: string } | null;
  if (error || !row?.plan_id || !row.path) return { ok: false, error: planError(error?.message ?? "") };
  return { ok: true, plan: row.plan_id, path: row.path };
}

// Step 3: verify. The Edge Function gets the caller's own session token (no shared secret) and re-checks everything.
export async function verifyPlan(plan: string): Promise<R> {
  if (!isUuid(plan)) return { ok: false, error: "Upload not found." };
  const sb = await createClient();
  const { data, error } = await sb.functions.invoke("plans-verify", { body: { plan } });
  if (error || (data as { ok?: boolean } | null)?.ok !== true) return { ok: false, error: "That file couldn't be verified. Upload a PDF, PNG, JPEG or WebP up to 25 MB." };
  return { ok: true };
}

// Step 4: publish (locks the room, checks the object is the one verified, versions, audits, notifies).
export async function publishPlan(event: string, plan: string): Promise<R<{ version: number }>> {
  if (!isUuid(event) || !isUuid(plan)) return { ok: false, error: "Upload not found." };
  await guardRecord("event", event);
  const sb = await createClient();
  const { data, error } = await sb.rpc("room_plan_publish", { p_plan: plan });
  if (error) return { ok: false, error: planError(error.message) };
  revalidatePath(`/events/${event}`);
  return { ok: true, version: Number(data) };
}

export async function discardPlan(plan: string): Promise<R> {
  if (!isUuid(plan)) return { ok: false, error: "Upload not found." };
  const sb = await createClient();
  const { error } = await sb.rpc("room_plan_discard", { p_plan: plan });
  return error ? { ok: false, error: planError(error.message) } : { ok: true };
}
