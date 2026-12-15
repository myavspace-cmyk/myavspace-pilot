// Gear plan vs approved scope (read-only, ships disabled: gear_reconciliation). Approved quotes and changes already draft
// gear sections (trg_quote_gear / trg_change_gear); this finds where the plan and the approved scope have drifted apart:
// a quote changed after approval (not possible through the app; only by a direct database edit), discount lines drafted as gear, gear still planned for scope that is no longer approved,
// credit or removal lines that were drafted as gear, crew lines drafted as gear, and approved changes with no sections.
// Nothing is changed automatically; the warehouse decides.
export const gearNorm = (p: string | null | undefined) => (p ?? "").trim().toLowerCase().replace(/\s+/g, " ");
type L = { label: string; qty: number; rate: number };
export type ScopeSection = { id: string; source: "quote" | "change" | "manual"; quote_id: string | null; change_id: string | null; line_no: number | null;
  label: string; quote_qty: number | null; hasGear: boolean };
export type ScopeIssue =
  | { kind: "qty_changed"; section: string; label: string; was: number; now: number }
  | { kind: "line_changed"; section: string; label: string; now: string }
  | { kind: "not_in_scope"; section: string; label: string; why: "quote_line_removed" | "quote_not_approved" | "change_not_approved" }
  | { kind: "credit_drafted"; section: string; label: string; alsoPlanned: string[] }
  | { kind: "crew_line"; section: string; label: string }
  | { kind: "change_without_gear"; change: string; title: string; lines: number };

/** line_no is the 1-based position of the line in the approving document (draft_gear_sections numbers from 1). */
export function gearScopeCheck(i: { sections: ScopeSection[]; approvedQuote: { id: string; lines: L[] } | null;
  approvedChanges: { id: string; title: string; lines: L[] }[]; positionNames: string[] }): ScopeIssue[] {
  const out: ScopeIssue[] = [];
  const pos = new Set(i.positionNames.map(gearNorm).filter((x) => x.length >= 2));
  const crewish = (label: string) => { const n = gearNorm(label); return [...pos].some((p) => n === p || n.startsWith(p + " ") || n.includes(" " + p + " ") || n.endsWith(" " + p)); };
  const chg = new Map(i.approvedChanges.map((c) => [c.id, c]));
  const planned = i.sections.filter((s) => s.hasGear);
  for (const s of i.sections) {
    if (s.source === "manual") continue;
    if (s.source === "quote") {
      if (!i.approvedQuote || s.quote_id !== i.approvedQuote.id) { if (s.hasGear) out.push({ kind: "not_in_scope", section: s.id, label: s.label, why: "quote_not_approved" }); continue; }
      const l = s.line_no != null ? i.approvedQuote.lines[s.line_no - 1] : undefined;
      if (!l) { if (s.hasGear) out.push({ kind: "not_in_scope", section: s.id, label: s.label, why: "quote_line_removed" }); continue; }
      if (Number(l.rate) < 0) { out.push({ kind: "credit_drafted", section: s.id, label: s.label, alsoPlanned: [] }); continue; }   // a discount line drafted as gear (defect A)
      if (gearNorm(l.label) !== gearNorm(s.label)) { out.push({ kind: "line_changed", section: s.id, label: s.label, now: l.label }); continue; }
      if (s.quote_qty != null && Number(l.qty) !== Number(s.quote_qty)) out.push({ kind: "qty_changed", section: s.id, label: s.label, was: Number(s.quote_qty), now: Number(l.qty) });
      if (!s.hasGear && crewish(s.label)) out.push({ kind: "crew_line", section: s.id, label: s.label });
      continue;
    }
    const c = s.change_id ? chg.get(s.change_id) : undefined;
    if (!c) { if (s.hasGear) out.push({ kind: "not_in_scope", section: s.id, label: s.label, why: "change_not_approved" }); continue; }
    const l = s.line_no != null ? c.lines[s.line_no - 1] : undefined;
    if (l && Number(l.rate) < 0) {
      // A credit or removal: it needs no gear, and gear planned elsewhere under a similar name may need to come off.
      const words = gearNorm(s.label).split(" ").filter((w) => w.length >= 4 && !["remove", "removal", "credit", "cancel", "less", "minus", "refund"].includes(w));
      const also = planned.filter((p) => p.id !== s.id && words.some((w) => gearNorm(p.label).includes(w))).map((p) => p.label);
      out.push({ kind: "credit_drafted", section: s.id, label: s.label, alsoPlanned: [...new Set(also)] });
      continue;
    }
    if (!s.hasGear && crewish(s.label)) out.push({ kind: "crew_line", section: s.id, label: s.label });
  }
  const drafted = new Set(i.sections.map((s) => s.change_id).filter(Boolean));
  for (const c of i.approvedChanges) {
    const gearish = c.lines.filter((l) => Number(l.rate) >= 0 && !crewish(l.label));
    if (gearish.length && !drafted.has(c.id)) out.push({ kind: "change_without_gear", change: c.id, title: c.title, lines: gearish.length });
  }
  return out;
}
