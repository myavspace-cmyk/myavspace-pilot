"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function markRead(f: FormData) {
  const sb = await createClient();
  const id = String(f.get("id") ?? "") || null;
  const go = String(f.get("go") ?? "");
  await sb.rpc("mark_notifications_read", { p_id: id });
  revalidatePath("/notifications");
  redirect(go.startsWith("/") && !go.startsWith("//") ? go : "/notifications");
}

// Deletes one of the signed-in person's own notifications (remove_notification checks ownership in the database).
export async function removeNotification(f: FormData) {
  const sb = await createClient();
  const back = f.get("back") === "/" ? "/" : "/notifications";
  const { error } = await sb.rpc("remove_notification", { p_id: String(f.get("id") ?? "") });
  revalidatePath("/"); revalidatePath("/notifications");
  redirect(error ? `${back}?err=${encodeURIComponent("Couldn't delete that notification. Try again.")}` : back);
}
