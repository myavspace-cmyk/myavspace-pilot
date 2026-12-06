"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export async function saveNote(f: FormData) {
  const sb = await createClient();
  const r = await sb.rpc("save_show_note", { p_event: v(f, "event"), p_well: v(f, "well"), p_improve: v(f, "improve"), p_remember: v(f, "remember"), p_shared: f.get("shared") === "on" });
  revalidatePath("/history");
  const ev = v(f, "event");
  if (v(f, "back") === "recap" && /^[0-9a-f-]{36}$/i.test(ev)) {
    revalidatePath(`/events/${ev}/recap`);
    redirect(`/events/${ev}/recap?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent("Notes saved.")}`}`);
  }
  redirect(`/history?${r.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent("Notes saved.")}`}#e-${v(f, "event")}`);
}
