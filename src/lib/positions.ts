import type { SupabaseClient } from "@supabase/supabase-js";

// People's master positions, skills and certifications, read through row-level security
// (callers only get rows for people they can already see).
export type PersonPos = { position_id: string; acronym: string; title: string; department_id: string; department: string; level: string | null; years: number | null; is_preferred: boolean };
export type PersonCert = { certification_id: string | null; name: string; status: string; expires_on: string | null };
export type PersonPro = { positions: PersonPos[]; preferred: PersonPos | null; skills: { id: string; name: string }[]; certs: PersonCert[]; verified: string[]; evaluated: string[]; gear: string[]; runs: string[] };

export const LEVEL_LABEL: Record<string, string> = { entry: "Entry Level", intermediate: "Intermediate", advanced: "Advanced", expert: "Expert" };
export const ASSIGNMENTS: [string, string][] = [
  ["load_in", "Load-in"], ["setup", "Setup"], ["rehearsal", "Rehearsal"], ["show", "Show"],
  ["standby", "Standby"], ["strike", "Load-out / Strike"], ["prep", "Equipment preparation"],
];
export const LEVEL_RANK: Record<string, number> = { entry: 1, intermediate: 2, advanced: 3, expert: 4 };
export const posLabel = (p: { acronym: string; title: string }) => (p.acronym.toLowerCase() === p.title.toLowerCase() ? p.title : `${p.acronym} — ${p.title}`);

export async function loadPeoplePro(sb: SupabaseClient, ids: string[]): Promise<Map<string, PersonPro>> {
  const out = new Map<string, PersonPro>();
  ids.forEach((id) => out.set(id, { positions: [], preferred: null, skills: [], certs: [], verified: [], evaluated: [], gear: [], runs: [] }));
  if (!ids.length) return out;
  const [{ data: ps }, { data: sk }, { data: cs }, { data: vs }, { data: es }, { data: gv }, { data: ug }] = await Promise.all([
    sb.from("user_positions").select("user_id, position_id, level, years, is_preferred, av_positions(acronym, title, department_id, display_order, av_departments(name, display_order))").in("user_id", ids).is("removed_at", null),
    sb.from("user_skills").select("user_id, skill_id, av_skills(name)").in("user_id", ids).is("removed_at", null),
    sb.from("user_certifications").select("user_id, certification_id, name, status, expires_on").in("user_id", ids).is("removed_at", null),
    sb.from("tech_verifications").select("user_id, av_positions(acronym)").in("user_id", ids),
    sb.from("tech_evaluations").select("user_id, av_positions(acronym)").in("user_id", ids),
    sb.from("tech_gear_verifications").select("user_id, av_positions(acronym)").in("user_id", ids),
    sb.from("user_gear").select("user_id, gear_items(brand, model)").in("user_id", ids),
  ]);
  type Row = { user_id: string; position_id: string; level: string | null; years: number | null; is_preferred: boolean;
    av_positions: { acronym: string; title: string; department_id: string; display_order: number; av_departments: { name: string; display_order: number } } };
  for (const r of (ps ?? []) as unknown as Row[]) {
    const p: PersonPos = { position_id: r.position_id, acronym: r.av_positions.acronym, title: r.av_positions.title, department_id: r.av_positions.department_id,
      department: r.av_positions.av_departments.name, level: r.level, years: r.years == null ? null : Number(r.years), is_preferred: r.is_preferred };
    const o = out.get(r.user_id); if (!o) continue;
    o.positions.push(p); if (p.is_preferred) o.preferred = p;
  }
  for (const o of out.values()) o.positions.sort((a, b) => Number(b.is_preferred) - Number(a.is_preferred) || a.department.localeCompare(b.department) || a.acronym.localeCompare(b.acronym));
  for (const r of (sk ?? []) as unknown as { user_id: string; skill_id: string; av_skills: { name: string } }[]) out.get(r.user_id)?.skills.push({ id: r.skill_id, name: r.av_skills.name });
  for (const r of (cs ?? []) as unknown as (PersonCert & { user_id: string })[]) out.get(r.user_id)?.certs.push(r);
  for (const r of (vs ?? []) as unknown as { user_id: string; av_positions: { acronym: string } | null }[]) if (r.av_positions) out.get(r.user_id)?.verified.push(r.av_positions.acronym);
  for (const r of (es ?? []) as unknown as { user_id: string; av_positions: { acronym: string } | null }[]) if (r.av_positions) out.get(r.user_id)?.evaluated.push(r.av_positions.acronym);
  for (const r of (gv ?? []) as unknown as { user_id: string; av_positions: { acronym: string } | null }[]) if (r.av_positions) out.get(r.user_id)?.gear.push(r.av_positions.acronym);
  for (const r of (ug ?? []) as unknown as { user_id: string; gear_items: { brand: string; model: string } | null }[]) if (r.gear_items) out.get(r.user_id)?.runs.push(`${r.gear_items.brand} ${r.gear_items.model}`);
  for (const o of out.values()) { o.gear.sort(); o.runs.sort(); o.evaluated.sort(); o.verified = o.verified.filter((a) => !o.evaluated.includes(a)).sort(); }
  return out;
}

// Text under a person's name: preferred master position, else their old free-text title.
export const underName = (pro: PersonPro | undefined, fallback: string | null | undefined) => (pro?.preferred ? posLabel(pro.preferred) : (fallback ?? "").trim() || null);
