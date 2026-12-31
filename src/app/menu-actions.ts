"use server";
// Saves or resets the signed-in user's own menu order (menu organizer). Display only; see src/lib/menu-organizer.ts.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { featureOn } from "@/lib/flags";
import { cleanPref, MENU_TITLE } from "@/lib/menu-organizer";

type Result = { ok: true } | { ok: false; error: string };
const known = (ws: string) => Object.prototype.hasOwnProperty.call(MENU_TITLE, ws);

export async function saveMenu(ws: string, order: string[], hidden: string[]): Promise<Result> {
  if (!featureOn("menu_organizer") || !known(ws)) return { ok: false, error: "Menu organizing isn't available." };
  const p = cleanPref(order, hidden);
  const sb = await createClient();
  const { error } = await sb.rpc("my_menu_save", { p_workstation: ws, p_order: p.order, p_hidden: p.hidden });
  if (error) return { ok: false, error: "Couldn't save your menu. Try again." };
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function resetMenu(ws: string): Promise<Result> {
  if (!featureOn("menu_organizer") || !known(ws)) return { ok: false, error: "Menu organizing isn't available." };
  const sb = await createClient();
  const { error } = await sb.rpc("my_menu_reset", { p_workstation: ws });
  if (error) return { ok: false, error: "Couldn't reset your menu. Try again." };
  revalidatePath("/", "layout");
  return { ok: true };
}
