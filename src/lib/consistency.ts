// Labor and equipment consistency checks (Connected Event Engine). Pure and read-only: compares records each role can
// already read and reports mismatches. Nothing is stored or changed, and a failed read is reported, never "all clear".
//   - crew dates outside the show dates (anyone who sees the positions);
//   - gear for a department with no crew in it, and crew in a department with no gear (production with gear access);
//   - crew requested with no gear list, or a gear list with no crew (production with gear access);
//   - position hours below the labor company's minimum call (that labor company only: its rates are private to it).
export type Issue = { id: string; level: "warn" | "info"; text: string; href: string | null };
export type ConsistencyInput = {
  eventId: string; start: string; end: string;
  reqs: { id: string; position: string; work_date: string; hours: number; headcount: number; status: string; labor_org: string | null; department: string | null }[];
  gear: { department: string | null; qty: number }[] | null;           // null: viewer has no gear access
  minCalls: { labor_org: string; position: string; min_hours: number }[] | null; // null: viewer isn't a labor company
  wrap?: { items: { id: string; level: "warn" | "info"; text: string }[] } | null; // wrap verification (production with gear access)
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const key = (s: string) => s.trim().toLowerCase();

export function consistencyChecks(i: ConsistencyInput): Issue[] {
  const out: Issue[] = []; const base = `/events/${i.eventId}`;
  const reqs = i.reqs.filter((r) => r.headcount > 0);

  const outside = reqs.filter((r) => r.work_date < i.start || r.work_date > i.end);
  if (outside.length) out.push({ id: "dates", level: "info", href: base,
    text: `${plural(outside.length, "crew position")} dated outside the show dates (${[...new Set(outside.map((r) => r.position))].slice(0, 3).join(", ")}): check it's a load-in or strike day` });

  if (i.gear) {
    const gearQty = new Map<string, number>(); let undept = 0, total = 0;
    for (const g of i.gear) { total += g.qty; if (g.department) gearQty.set(g.department, (gearQty.get(g.department) ?? 0) + g.qty); else undept += g.qty; }
    const crewDepts = new Set(reqs.map((r) => r.department).filter((d): d is string => !!d));
    if (reqs.length && total === 0) out.push({ id: "no-gear", level: "info", href: `${base}/gear`, text: "Crew is requested but the gear list is empty" });
    if (!reqs.length && total > 0) out.push({ id: "no-crew", level: "info", href: base, text: "Gear is listed but no crew is requested" });
    if (reqs.length && total > 0) {
      for (const [d, q] of [...gearQty].sort()) if (!crewDepts.has(d))
        out.push({ id: `gear-only:${d}`, level: "warn", href: base, text: `${d}: ${plural(q, "gear unit")} listed but no ${d.toLowerCase()} crew requested` });
      for (const d of [...crewDepts].sort()) if (!gearQty.has(d))
        out.push({ id: `crew-only:${d}`, level: "info", href: `${base}/gear`, text: `${d}: crew requested but no ${d.toLowerCase()} gear listed` });
      if (undept) out.push({ id: "gear-undept", level: "info", href: "/warehouse", text: `${plural(undept, "gear unit")} with no department set, so they can't be matched to crew` });
    }
  }

  if (i.minCalls) {
    const min = new Map(i.minCalls.map((m) => [`${m.labor_org}|${key(m.position)}`, Number(m.min_hours)]));
    for (const r of reqs) {
      const m = r.labor_org ? min.get(`${r.labor_org}|${key(r.position)}`) : undefined;
      if (m && r.hours < m) out.push({ id: `min:${r.id}`, level: "warn", href: base,
        text: `${r.position} on ${r.work_date}: ${r.hours} h requested, below your ${m} h minimum call` });
    }
  }
  for (const w of i.wrap?.items ?? []) out.push({ id: w.id, level: w.level, text: w.text, href: `${base}/wrap` });
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "warn" ? -1 : 1));
}
