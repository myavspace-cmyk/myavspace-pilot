"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { noteVersion, type NoteFields } from "@/lib/note-version";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export async function saveNote(f: FormData) {
  const sb = await createClient();
  const ev0 = v(f, "event");
  const bounce = (m: string): never => {
    if (v(f, "back") === "recap" && /^[0-9a-f-]{36}$/i.test(ev0)) redirect(`/events/${ev0}/recap?err=${encodeURIComponent(m)}`);
    redirect(`/history?err=${encodeURIComponent(m)}#e-${ev0}`);
  };
  // Lost-update guard: refuse if the note changed since this form was loaded (or can't be checked).
  if (!/^[0-9a-f-]{36}$/i.test(ev0) || !f.has("was")) bounce("Reload the page and try again.");
  const { data: { user } } = await sb.auth.getUser();
  const cur = user ? await sb.from("show_notes").select("went_well, improve, remember, shared").eq("event_id", ev0).eq("author", user.id).maybeSingle() : null;
  if (!cur || cur.error) bounce("Couldn't check your saved notes. Nothing was changed; try again.");
  if (noteVersion((cur!.data ?? null) as NoteFields) !== v(f, "was")) bounce("Your notes changed in another tab or device. Nothing was overwritten; reload to see them, then save again.");
  const r = await sb.rpc("save_show_note", { p_event: v(f, "event"), p_well: v(f, "well"), p_improve: v(f, "improve"), p_remember: v(f, "remember"), p_shared: f.get("shared") === "on" });
  revalidatePath("/history");
  const ev = v(f, "event");
  if (v(f, "back") === "recap" && /^[0-9a-f-]{36}$/i.test(ev)) {
    revalidatePath(`/events/${ev}/recap`);
    redirect(`/events/${ev}/recap?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent("Notes saved.")}`}`);
  }
  redirect(`/history?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent("Notes saved.")}`}#e-${v(f, "event")}`);
}
