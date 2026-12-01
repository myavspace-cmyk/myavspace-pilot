"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

export async function respondOffer(f: FormData) {
  const sb = await createClient();
  const accept = f.get("accept") === "1";
  const { error } = await sb.rpc("respond_offer", { p_offer: String(f.get("offer")), p_accept: accept });
  revalidatePath("/schedule");
  redirect(`/schedule?v=agenda&${error ? `err=${encodeURIComponent(errMsg(error))}` : `msg=${accept ? "Booking confirmed." : "Offer declined."}`}`);
}
