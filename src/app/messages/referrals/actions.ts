"use server";
import { revalidatePath } from "next/cache";
import { sessionUser } from "@/lib/session";
import { UUID } from "@/lib/share-marketing";

export async function sendReferralMessage(other: string, body: string): Promise<{ ok: boolean; error?: string }> {
  if (!UUID.test(other) || typeof body !== "string" || !body.trim() || body.trim().length > 2000)
    return { ok: false, error: "Enter a message of up to 2000 characters." };
  const { supabase, user } = await sessionUser();
  if (!user) return { ok: false, error: "Please sign in again." };
  const { error } = await supabase.rpc("send_referral_message", { p_other: other, p_body: body });
  if (error) return { ok: false, error: error.message.includes("too fast") ? "You are sending messages too fast. Wait a minute." : "This message could not be sent. Check the conversation and try again." };
  revalidatePath(`/messages/referrals/${other}`);
  revalidatePath("/messages");
  return { ok: true };
}

export async function markReferralChatRead(other: string) {
  if (!UUID.test(other)) return;
  const { supabase, user } = await sessionUser();
  if (!user) return;
  await supabase.rpc("mark_referral_chat_read", { p_other: other });
  revalidatePath("/notifications");
}
