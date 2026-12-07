"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function back(err: unknown, msg: string, anchor = ""): never {
  revalidatePath("/admin/gear");
  redirect(`/admin/gear?${err ? `err=${encodeURIComponent(errMsg(err))}` : `msg=${encodeURIComponent(msg)}`}${anchor ? `#${anchor}` : ""}`);
}

// MyAVSpace admin: add or edit a piece of gear (with optional photo)
export async function saveGear(f: FormData) {
  const sb = await createClient();
  let photo: string | null = null;
  const file = f.get("photo");
  if (file instanceof File && file.size > 0) {
    if (file.size > 4 * 1024 * 1024) back("Photos must be 4 MB or smaller.", "");
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) back("Upload a JPG, PNG or WebP photo.", "");
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${crypto.randomUUID()}.${ext}`;
    const up = await sb.storage.from("gear-photos").upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) back(up.error, "");
    photo = path;
  }
  const positions = f.getAll("positions").map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  const id = v(f, "id");
  const { data, error } = await sb.rpc("admin_save_gear", { p_id: id || null, p_positions: positions, p_brand: v(f, "brand"), p_model: v(f, "model"),
    p_category: v(f, "category"), p_description: v(f, "description"), p_tips: v(f, "tips"), p_manual_url: v(f, "manual_url"), p_photo_path: photo,
    p_active: v(f, "active") !== "0" });
  back(error, id ? "Gear saved." : "Gear added. Now add at least one quiz question for it.", data ? `g-${data}` : "");
}

export async function setGearActive(f: FormData) {
  const sb = await createClient();
  const { data: bank } = await sb.rpc("admin_gear_bank");
  const g = ((bank ?? []) as { gear_id: string; brand: string; model: string; category: string; description: string | null; tips: string | null;
    manual_url: string | null; position_ids: string[] }[]).find((x) => x.gear_id === v(f, "id"));
  if (!g) back("Gear not found", "");
  const on = v(f, "on") === "1";
  const { error } = await sb.rpc("admin_save_gear", { p_id: g.gear_id, p_positions: g.position_ids, p_brand: g.brand, p_model: g.model, p_category: g.category,
    p_description: g.description ?? "", p_tips: g.tips ?? "", p_manual_url: g.manual_url ?? "", p_photo_path: null, p_active: on });
  back(error, on ? "Gear is back on the lists." : "Gear hidden from techs.", `g-${g.gear_id}`);
}

// MyAVSpace admin: add or edit a quiz question for a piece of gear
export async function saveGearQuestion(f: FormData) {
  const sb = await createClient();
  const opts = [0, 1, 2, 3].map((i) => v(f, `opt${i}`));
  const answerRaw = Number(v(f, "answer"));
  // the answer index refers to the typed boxes; drop empty boxes and shift the index to match
  const kept = opts.map((o, i) => ({ o, i })).filter((x) => x.o !== "");
  const answer = kept.findIndex((x) => x.i === answerRaw);
  const { error } = await sb.rpc("admin_save_gear_question", { p_id: v(f, "id") || null, p_gear: v(f, "gear"), p_prompt: v(f, "prompt"),
    p_options: kept.map((x) => x.o), p_answer: answer, p_active: v(f, "active") !== "0" });
  back(error, v(f, "id") ? "Question saved." : "Question added.", `g-${v(f, "gear")}`);
}
