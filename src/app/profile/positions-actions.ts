"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

function back(error: unknown, msg: string, anchor = "positions"): never {
  revalidatePath("/", "layout");
  redirect(`/profile?tab=skills&${error ? `err=${encodeURIComponent(errMsg(error))}` : `msg=${encodeURIComponent(msg)}`}#${anchor}`);
}

export async function savePositions(f: FormData) {
  const sb = await createClient();
  let rows: unknown = [];
  try { rows = JSON.parse(String(f.get("payload") ?? "[]")); } catch { rows = []; }
  const pref = String(f.get("preferred") ?? "") || null;
  const { error } = await sb.rpc("save_my_positions", { p_rows: rows, p_preferred: pref });
  back(error, "Professional positions saved.");
}

export async function saveSkills(f: FormData) {
  const sb = await createClient();
  const ids = f.getAll("skill").map(String).filter(Boolean);
  const { error } = await sb.rpc("save_my_skills", { p_skills: ids });
  back(error, "Specializations saved.", "skills");
}

export async function addCertification(f: FormData) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect("/login");
  const v = (k: string) => String(f.get(k) ?? "").trim();
  let doc: string | null = null;
  const file = f.get("doc");
  if (file instanceof File && file.size > 0) {
    if (file.size > 4 * 1024 * 1024) back("Documents must be 4 MB or smaller.", "", "certs");
    if (!/^(application\/pdf|image\/(png|jpe?g|webp|heic))$/.test(file.type)) back("Upload a PDF or an image.", "", "certs");
    const path = `${user.id}/${crypto.randomUUID()}-${file.name.replace(/[^\w.\-]+/g, "_").slice(-80)}`;
    const up = await sb.storage.from("cert-docs").upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) back(up.error, "", "certs");
    doc = path;
  }
  const { error } = await sb.rpc("add_my_certification", {
    p_cert: v("cert") || null, p_name: v("name"), p_issuer: v("issuer"), p_issued: v("issued") || null, p_expires: v("expires") || null, p_doc: doc,
  });
  back(error, "Certification added as self-reported.", "certs");
}

export async function removeCertification(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("remove_my_certification", { p_id: String(f.get("id") ?? "") });
  back(error, "Certification removed.", "certs");
}
