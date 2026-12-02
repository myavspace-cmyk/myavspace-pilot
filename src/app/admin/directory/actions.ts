"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
function back(f: FormData, error: unknown, msg: string): never {
  revalidatePath("/admin/directory");
  const keep = new URLSearchParams();
  for (const k of ["tab", "q", "dept", "status", "flag"]) if (v(f, `_${k}`)) keep.set(k, v(f, `_${k}`));
  keep.set(error ? "err" : "msg", error ? errMsg(error) : msg);
  redirect(`/admin/directory?${keep.toString()}${v(f, "_anchor") ? `#${v(f, "_anchor")}` : ""}`);
}
const aliases = (s: string) => s.split(/[;,\n]/).map((x) => x.trim()).filter(Boolean);

export async function savePosition(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("admin_save_position", {
    p_id: v(f, "id") || null, p_department: v(f, "department"), p_title: v(f, "title"), p_acronym: v(f, "acronym"),
    p_overview: v(f, "overview"), p_aliases: aliases(v(f, "aliases")), p_qual_note: v(f, "qual_note"), p_active: f.get("active") === "on",
  });
  back(f, error, v(f, "id") ? "Position saved." : "Position added.");
}
export async function setActive(f: FormData) {
  const sb = await createClient();
  const on = v(f, "active") === "1";
  const { error } = await sb.rpc("admin_set_position_active", { p_id: v(f, "id"), p_active: on });
  back(f, error, on ? "Position reactivated." : "Position deactivated. Profiles and past bookings keep it.");
}
export async function move(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("admin_move", { p_kind: v(f, "kind"), p_id: v(f, "id"), p_dir: Number(v(f, "dir")) });
  back(f, error, "Order updated.");
}
export async function saveDepartment(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("admin_save_department", { p_id: v(f, "id") || null, p_name: v(f, "name"), p_active: f.has("active") ? f.get("active") === "on" : true });
  back(f, error, v(f, "id") ? "Department saved." : "Department added.");
}
export async function resolveReview(f: FormData) {
  const sb = await createClient();
  const { error } = await sb.rpc("admin_resolve_review", { p_id: v(f, "id"), p_note: v(f, "note") });
  back(f, error, "Marked as reviewed.");
}

// CSV with a header row. Columns: department, acronym, title, responsibility, aliases (separated by ;), qualification_note.
function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}
export async function importCsv(f: FormData) {
  const sb = await createClient();
  const file = f.get("file");
  let text = v(f, "csv");
  if (file instanceof File && file.size > 0) {
    if (file.size > 2 * 1024 * 1024) back(f, "CSV files must be 2 MB or smaller.", "");
    text = await file.text();
  }
  const rows = parseCsv(text.replace(/^﻿/, ""));
  if (rows.length < 2) back(f, "Paste or upload a CSV with a header row and at least one position.", "");
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z]+/g, "_").replace(/^_|_$/g, ""));
  const col = (n: string[]) => head.findIndex((h) => n.includes(h));
  const ix = { d: col(["department"]), a: col(["acronym"]), t: col(["title", "position", "position_title"]), r: col(["responsibility", "overview", "responsibility_overview"]),
    al: col(["aliases", "alias"]), qn: col(["qualification_note", "qualification", "certification"]) };
  if (ix.d < 0 || ix.a < 0 || ix.t < 0 || ix.r < 0) back(f, "The header row needs department, acronym, title and responsibility columns.", "");
  const data = rows.slice(1).map((r) => ({
    department: r[ix.d]?.trim(), acronym: r[ix.a]?.trim(), title: r[ix.t]?.trim(), responsibility: r[ix.r]?.trim(),
    aliases: ix.al >= 0 ? aliases(r[ix.al] ?? "") : [], qualification_note: ix.qn >= 0 ? (r[ix.qn] ?? "").trim() : "",
  }));
  const { data: res, error } = await sb.rpc("admin_import_positions", { p_rows: data });
  const x = res as { rows: number; inserted: number; updated: number; new_departments: number } | null;
  back(f, error, x ? `Imported ${x.rows} rows: ${x.inserted} new, ${x.updated} updated, ${x.new_departments} new departments. Nothing was removed.` : "Imported.");
}
