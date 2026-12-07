"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

// Every action here calls an admin-only database function: the database refuses anyone who isn't a MyAVSpace admin.
const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const isId = (x: string) => /^[0-9a-f-]{36}$/i.test(x);
function back(pos: string, tab: string, err: unknown, msg: string, anchor = ""): never {
  const base = isId(pos) ? `/admin/quizzes/${pos}` : "/admin/quizzes";
  revalidatePath(base);
  redirect(`${base}?tab=${tab}&${err ? `err=${encodeURIComponent(errMsg(err))}` : `msg=${encodeURIComponent(msg)}`}${anchor ? `#${anchor}` : ""}`);
}

export async function saveSettings(f: FormData) {
  const sb = await createClient(); const pos = v(f, "position");
  const { error } = await sb.rpc("admin_quiz_settings", { p_position: pos, p_per_attempt: Number(v(f, "per_attempt")), p_pass_pct: Number(v(f, "pass_pct")),
    p_retry_hours: Number(v(f, "retry_hours")), p_intro: v(f, "intro") });
  back(pos, "settings", error, "Settings saved. Publish to put them live.");
}

export async function setStatus(f: FormData) {
  const sb = await createClient(); const pos = v(f, "position"); const action = v(f, "action");
  const { data, error } = await sb.rpc("admin_quiz_status", { p_position: pos, p_action: action });
  const msg: Record<string, string> = { publish: `Published as version ${data ?? ""}. Techs get it on their next attempt.`, unpublish: "Unpublished. Techs can't take it; badges they earned stay.",
    archive: "Archived.", restore: "Restored. Publish it when it's ready." };
  back(pos, v(f, "tab") || "questions", error, msg[action] ?? "Saved.");
}

export async function saveQuestion(f: FormData) {
  const sb = await createClient(); const pos = v(f, "position");
  const qtype = v(f, "qtype") === "true_false" ? "true_false" : "multiple_choice";
  let image: string | null = null;
  const file = f.get("image");
  if (file instanceof File && file.size > 0) {
    if (file.size > 4 * 1024 * 1024) back(pos, "questions", "Question images must be 4 MB or smaller.", "");
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) back(pos, "questions", "Upload a JPG, PNG, WebP or GIF image.", "");
    const path = `questions/${crypto.randomUUID()}.${file.type.split("/")[1].replace("jpeg", "jpg")}`;
    const up = await sb.storage.from("quiz-media").upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) back(pos, "questions", up.error, "");
    image = path;
  }
  const opts = [0, 1, 2, 3, 4, 5].map((i) => v(f, `opt${i}`));
  const kept = opts.map((o, i) => ({ o, i })).filter((x) => x.o !== "");
  const answer = qtype === "true_false" ? Number(v(f, "tf_answer")) : kept.findIndex((x) => x.i === Number(v(f, "answer")));
  const id = v(f, "id");
  const { data, error } = await sb.rpc("admin_question_save", { p_id: id || null, p_position: pos, p_qtype: qtype, p_prompt: v(f, "prompt"),
    p_options: kept.map((x) => x.o), p_answer: Number.isFinite(answer) ? answer : -1, p_explanation: v(f, "explanation"), p_image_path: image,
    p_clear_image: v(f, "clear_image") === "1", p_active: v(f, "active") === "1" });
  back(pos, "questions", error, id ? "Question saved. Publish to put it live." : "Question added to the bank. Publish to put it live.", data ? `q-${data}` : "");
}

export async function removeQuestion(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("admin_question_remove", { p_id: v(f, "id") });
  back(v(f, "position"), "questions", error, "Question removed from the bank. Past versions and results keep it.");
}

export async function moveItem(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("admin_move", { p_kind: v(f, "kind"), p_id: v(f, "id"), p_dir: Number(v(f, "dir")) });
  back(v(f, "position"), v(f, "tab"), error, "Moved.", `${v(f, "kind")[0]}-${v(f, "id")}`);
}

export async function saveSection(f: FormData) {
  const sb = await createClient(); const pos = v(f, "position"); const id = v(f, "id");
  const { data, error } = await sb.rpc("admin_section_save", { p_id: id || null, p_position: pos, p_title: v(f, "title"), p_body: v(f, "body"), p_tip: v(f, "tip") });
  back(pos, "study", error, id ? "Section saved." : "Section added.", data ? `s-${data}` : "");
}
export async function removeSection(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("admin_section_remove", { p_id: v(f, "id") });
  back(v(f, "position"), "study", error, "Section deleted.");
}

// Called by the uploader after the file is already in storage (or with a link).
export async function addMedia(f: FormData) {
  const sb = await createClient(); const pos = v(f, "position");
  const section = v(f, "section");
  const { error } = await sb.rpc("admin_media_save", { p_position: pos, p_section: isId(section) ? section : null, p_kind: v(f, "kind"),
    p_title: v(f, "title"), p_path: v(f, "path") || null, p_url: v(f, "url") || null });
  back(pos, "study", error, "Study material added.");
}
export async function removeMedia(f: FormData) {
  const sb = await createClient();
  const { data, error } = await sb.rpc("admin_media_remove", { p_id: v(f, "id") });
  if (!error && typeof data === "string" && data) await sb.storage.from("quiz-media").remove([data]);
  back(v(f, "position"), "study", error, "Study material removed.");
}

export async function saveRequirement(f: FormData) {
  const sb = await createClient(); const pos = v(f, "position"); const id = v(f, "id");
  const { error } = await sb.rpc("admin_requirement_save", { p_id: id || null, p_position: pos, p_text: v(f, "text"), p_required: v(f, "required") === "1" });
  back(pos, "evaluation", error, id ? "Requirement saved." : "Requirement added.");
}
export async function removeRequirement(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("admin_requirement_remove", { p_id: v(f, "id") });
  back(v(f, "position"), "evaluation", error, "Requirement removed. Past evaluations keep their record.");
}

// Preview: graded here from the admin's own copy of the bank; nothing is recorded.
export async function gradePreview(f: FormData) {
  const sb = await createClient(); const pos = v(f, "position");
  const { data, error } = await sb.rpc("admin_quiz_get", { p_position: pos });
  if (error) back(pos, "questions", error, "");
  const qs = ((data as { questions: { id: string; answer: number }[] }).questions) ?? [];
  const ids = v(f, "ids").split(",").filter(isId);
  const marks = ids.map((id) => { const q = qs.find((x) => x.id === id); return q && v(f, `q_${id}`) !== "" && Number(v(f, `q_${id}`)) === q.answer ? "1" : "0"; });
  redirect(`/admin/quizzes/${pos}/preview?ids=${ids.join(",")}&marks=${marks.join("")}`);
}
