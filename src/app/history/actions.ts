"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { parseNoteVersion } from "@/lib/note-version";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export async function saveNote(f: FormData) {
  const sb = await createClient();
  const ev0 = v(f, "event");
  const bounce = (m: string): never => {
    if (v(f, "back") === "recap" && /^[0-9a-f-]{36}$/i.test(ev0)) redirect(`/events/${ev0}/recap?err=${encodeURIComponent(m)}`);
    redirect(`/history?err=${encodeURIComponent(m)}#e-${ev0}`);
  };
  // Lost-update guard (atomic in the database, Issue #47): save only if the note is still the version this form loaded.
  const ver = parseNoteVersion(v(f, "was"));
  if (!/^[0-9a-f-]{36}$/i.test(ev0) || !f.has("was") || !ver.ok) bounce("Reload the page and try again.");
  const { data: { user } } = await sb.auth.getUser();
  if (!user) bounce("Sign in again to save your notes.");
  const r = await sb.rpc("save_show_note_checked", { p_event: ev0, p_well: v(f, "well"), p_improve: v(f, "improve"), p_remember: v(f, "remember"), p_shared: f.get("shared") === "on", p_was: ver.ok ? ver.was : null });
  revalidatePath("/history");
  const ev = v(f, "event");
  if (v(f, "back") === "recap" && /^[0-9a-f-]{36}$/i.test(ev)) {
    revalidatePath(`/events/${ev}/recap`);
    redirect(`/events/${ev}/recap?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent("Notes saved.")}`}`);
  }
  redirect(`/history?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent("Notes saved.")}`}#e-${v(f, "event")}`);
}
