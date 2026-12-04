"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const int = (f: FormData, k: string) => { const n = Math.floor(Number(v(f, k))); return Number.isFinite(n) ? n : -1; };
function done(f: FormData, r: { error: unknown } | null, msg: string): never {
  const id = v(f, "event");
  revalidatePath(`/events/${id}/gear`); revalidatePath(`/events/${id}`); revalidatePath("/warehouse");
  const sec = v(f, "section");
  redirect(`/events/${id}/gear?${r?.error ? `err=${encodeURIComponent(errMsg(r.error))}` : `msg=${encodeURIComponent(msg)}`}${sec ? `#s-${sec}` : ""}`);
}

export async function setWindow(f: FormData) {
  const sb = await createClient();
  done(f, await sb.rpc("set_gear_window", { p_event: v(f, "event"), p_prep: int(f, "prep"), p_return: int(f, "return") }), "Hold days saved.");
}

export async function addLine(f: FormData) {
  const sb = await createClient();
  const section = v(f, "section"), item = v(f, "item"), qty = int(f, "qty");
  if (!item) done(f, { error: "Choose an item." }, "");
  if (qty <= 0) done(f, { error: "Enter a quantity of 1 or more." }, "");
  // Adding an item that's already in the section adds to its quantity.
  const { data: cur } = await sb.from("gear_lines").select("qty").eq("section_id", section).eq("item_id", item).maybeSingle();
  done(f, await sb.rpc("set_gear_line", { p_section: section, p_item: item, p_qty: (cur?.qty ?? 0) + qty }), cur ? "Quantity added." : "Item added.");
}

export async function setQty(f: FormData) {
  const sb = await createClient();
  const qty = f.get("remove") ? 0 : int(f, "qty");
  if (qty < 0) done(f, { error: "Enter a quantity of 0 or more." }, "");
  done(f, await sb.rpc("set_gear_line", { p_section: v(f, "section"), p_item: v(f, "item"), p_qty: qty }), qty === 0 ? "Item removed." : "Quantity saved.");
}

export async function applyKit(f: FormData) {
  const sb = await createClient();
  if (!v(f, "kit")) done(f, { error: "Choose a kit." }, "");
  const remember = f.get("remember") === "on";
  done(f, await sb.rpc("apply_kit", { p_section: v(f, "section"), p_kit: v(f, "kit"), p_remember: remember }),
    remember ? "Kit added. Quote lines with this wording will fill in automatically next time." : "Kit added.");
}

export async function saveAsKit(f: FormData) {
  const sb = await createClient();
  done(f, await sb.rpc("save_section_as_kit", { p_section: v(f, "section"), p_name: v(f, "name") }),
    "Saved as a kit. Quote lines with this wording will fill in automatically next time.");
}

export async function clearFlag(f: FormData) {
  const sb = await createClient();
  done(f, await sb.rpc("clear_gear_flag", { p_section: v(f, "section") }), "Marked as reviewed.");
}

export async function addSection(f: FormData) {
  const sb = await createClient();
  const r = await sb.rpc("add_gear_section", { p_event: v(f, "event"), p_label: v(f, "label") });
  if (!r.error && r.data) f.set("section", String(r.data));
  done(f, r, "Section added.");
}

export async function deleteSection(f: FormData) {
  const sb = await createClient();
  if (f.get("confirm") !== "on") done(f, { error: "Tick the box to confirm deleting the section." }, "");
  const sec = v(f, "section"); f.delete("section");
  done(f, await sb.rpc("delete_gear_section", { p_section: sec }), "Section deleted.");
}
