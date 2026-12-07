import { createClient } from "@/lib/supabase/server";

const esc = (s: unknown) => { const t = s == null ? "" : String(s); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };

// CSV export of the whole directory, in the same columns the importer reads (plus id and status columns).
export async function GET() {
  const sb = await createClient();
  const { data: ok } = await sb.rpc("admin_can", { p_perm: "content" });
  if (!ok) return new Response("Only MyAVSpace admins can export the directory.", { status: 403 });
  const { data } = await sb.from("av_positions")
    .select("id, acronym, title, overview, aliases, qualification_note, active, display_order, review_flag, review_resolved, review_note, av_departments(name, display_order)");
  type R = { id: string; acronym: string; title: string; overview: string; aliases: string[]; qualification_note: string | null; active: boolean; display_order: number;
    review_flag: boolean; review_resolved: boolean; review_note: string | null; av_departments: { name: string; display_order: number } };
  const rows = ((data ?? []) as unknown as R[]).sort((a, b) => a.av_departments.display_order - b.av_departments.display_order || a.display_order - b.display_order);
  const head = ["department", "acronym", "title", "responsibility", "aliases", "qualification_note", "active", "display_order", "id", "review_status", "review_note"];
  const lines = [head.join(","), ...rows.map((r) => [r.av_departments.name, r.acronym, r.title, r.overview, r.aliases.join("; "), r.qualification_note, r.active ? "yes" : "no",
    r.display_order, r.id, r.review_flag ? (r.review_resolved ? "reviewed" : "needs review") : "", r.review_note].map(esc).join(","))];
  return new Response("﻿" + lines.join("\r\n") + "\r\n", {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="myavspace-position-directory.csv"`, "cache-control": "no-store" },
  });
}
