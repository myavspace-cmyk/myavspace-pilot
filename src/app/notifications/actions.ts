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
