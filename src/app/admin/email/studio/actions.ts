"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { normalizeEmailDesign, emailDesignIssues, emailImageUrl } from "../../../../../supabase/functions/_shared/email-design";

type Result = { ok: boolean; error?: string; id?: string; url?: string };
const failure = (error: unknown): Result => ({ ok: false, error: errMsg(error) });
function checked(scope: string, version: number, raw: unknown) {
  if (!/^[a-z0-9_]{1,80}$/.test(scope) || !Number.isSafeInteger(version) || version < 0) throw new Error("Invalid design request.");
  const r = raw as Record<string, unknown>;
  if (!r || typeof r !== "object") throw new Error("Invalid design.");
  if ((r.logoUrl && !emailImageUrl(r.logoUrl)) || (r.bannerUrl && !emailImageUrl(r.bannerUrl))) throw new Error("Use HTTPS image URLs.");
  const d = normalizeEmailDesign(raw);
  if (!Array.isArray(r.blocks) || r.blocks.length !== d.blocks.length || r.blocks.some((raw: unknown, i: number) => {
    if (!raw || typeof raw !== "object") return true;
    const b = raw as Record<string, unknown>;
    return Object.entries(d.blocks[i]).some(([key,value]) => b[key] !== value);
  })) throw new Error("Check the email blocks and their links.");
  if (d.blocks.some(b => (b.type === "image" && (!b.url || !b.alt.trim())) || (b.type === "button" && (!b.url || !b.label.trim()))))
    throw new Error("Images need a URL and description. Buttons need a link and label.");
  const issues = emailDesignIssues(d);
  if (issues.length) throw new Error(issues.join(" "));
  return d;
}
export async function saveStudio(scope: string, version: number, raw: unknown, mode: "draft" | "publish" | "schedule", at?: string): Promise<Result> {
  try {
    const design = checked(scope, version, raw);
    const sb = await createClient();
    const r = mode === "publish"
      ? await sb.rpc("admin_email_design_save", { p_scope: scope, p_version: version, p_design: design })
      : await sb.rpc("admin_studio_save_draft", { p_scope: scope, p_version: version, p_design: design,
          p_publish_at: mode === "schedule" ? at : null });
    if (r.error) return failure(r.error);
    revalidatePath("/admin/email/studio"); revalidatePath("/admin/email");
    return { ok: true, id: typeof r.data === "string" ? r.data : undefined };
  } catch (e) { return failure(e); }
}
export async function changeStudioDraft(id: string, op: "publish" | "cancel"): Promise<Result> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Invalid draft." };
  const sb = await createClient();
  const { error } = await sb.rpc(op === "publish" ? "admin_studio_publish" : "admin_studio_cancel", { p_id: id });
  if (error) return failure(error);
  revalidatePath("/admin/email/studio"); revalidatePath("/admin/email");
  return { ok: true };
}
export async function testStudio(scope: string, raw: unknown): Promise<Result> {
  try {
    const d = checked(scope, 0, raw);
    const sb = await createClient();
    const { error } = await sb.rpc("admin_studio_test", { p_scope: scope, p_design: d });
    return error ? failure(error) : { ok: true };
  } catch (e) { return failure(e); }
}
export async function uploadStudioAsset(f: FormData): Promise<Result> {
  const file = f.get("image");
  if (!(file instanceof File) || !["image/png","image/jpeg","image/webp"].includes(file.type) || file.size < 12 || file.size > 524288)
    return { ok: false, error: "Choose a PNG, JPEG or WebP image up to 512 KB." };
  const sb = await createClient();
  const { data, error } = await sb.rpc("admin_studio_upload", {
    p_name: file.name.slice(0,120), p_mime: file.type, p_base64: Buffer.from(await file.arrayBuffer()).toString("base64"),
  });
  if (error || typeof data !== "string") return failure(error ?? new Error("Upload failed."));
  revalidatePath("/admin/email/studio");
  return { ok: true, id: data, url: "https://myavspace.app/api/email-assets/" + data };
}
