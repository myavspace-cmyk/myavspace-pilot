// Crew desk (labor departments inside production companies, and labor-provider companies): pure rules, unit-tested.
// Works on rows the signed-in coordinator can already read through row-level security.

export type DeskReq = { id: string; event_id: string; position: string; work_date: string; call_time: string | null; headcount: number; status: string; labor_org: string | null;
  events: { name: string; venue: string | null; city: string | null } | null };
export type DeskOffer = { request_id: string; status: string };
export type DeskHours = { offer_id: string; event_id: string; hours: number | null; status: string; submitted_at: string | null;
  offers: { staffing_requests: { labor_org: string | null; position: string; work_date: string } | null } | null; events: { name: string } | null };

/** Who gets the crew desk instead of the shared home. Office staff of a labor-provider company, or members of a production
 *  company's Labor department who aren't company admins (admins keep the production dashboard). Dual-role accounts and a
 *  failed membership lookup keep the shared home. `department` comes from the membership row (looked up by the page). */
export function crewDeskOrg(s: { isFreelancer: boolean; membershipsError?: boolean; memberships: { org_id: string; role: string; orgs: { kind: string } | null }[] },
  department: string | null) {
  const m = s.memberships[0];
  if (s.membershipsError || s.isFreelancer || !m?.orgs) return null;
  if (m.orgs.kind === "labor") return m.org_id;
  if (m.orgs.kind === "production" && department === "labor" && m.role !== "admin") return m.org_id;
  return null;
}

export type DeskRow = DeskReq & { confirmed: number; waiting: number; declined: number; open: number };
/** Requests routed to this labor org from today on, with crew counts. Filled requests are fully staffed. Soonest first. */
export function deskRows(reqs: DeskReq[], offers: DeskOffer[], laborOrg: string, today: string): DeskRow[] {
  const by = new Map<string, { c: number; w: number; d: number }>();
  offers.forEach((o) => { const x = by.get(o.request_id) ?? { c: 0, w: 0, d: 0 }; if (o.status === "confirmed") x.c++; else if (o.status === "sent") x.w++; else if (o.status === "declined") x.d++; by.set(o.request_id, x); });
  return reqs.filter((r) => r.labor_org === laborOrg && r.work_date >= today && (r.status === "routed" || r.status === "filled"))
    .map((r) => { const x = by.get(r.id) ?? { c: 0, w: 0, d: 0 }; const confirmed = r.status === "filled" ? r.headcount : Math.min(x.c, r.headcount);
      return { ...r, confirmed, waiting: x.w, declined: x.d, open: Math.max(0, r.headcount - confirmed - (r.status === "filled" ? 0 : x.w)) }; })
    .sort((a, b) => a.work_date.localeCompare(b.work_date) || ((a.call_time == null ? 1 : 0) - (b.call_time == null ? 1 : 0) || (a.call_time ?? "").localeCompare(b.call_time ?? "")));
}

/** Older requests still open: routed, not filled, work date in the last `days` days, with seats never confirmed. These
 *  need a decision (fill late, close, or reconcile hours), so they stay visible instead of silently dropping off. */
export function pastUnresolved(reqs: DeskReq[], offers: DeskOffer[], laborOrg: string, today: string, from: string) {
  const c = new Map<string, number>();
  offers.forEach((o) => { if (o.status === "confirmed") c.set(o.request_id, (c.get(o.request_id) ?? 0) + 1); });
  return reqs.filter((r) => r.labor_org === laborOrg && r.status === "routed" && r.work_date < today && r.work_date >= from)
    .map((r) => ({ ...r, confirmed: Math.min(c.get(r.id) ?? 0, r.headcount) }))
    .filter((r) => r.confirmed < r.headcount)
    .sort((a, b) => b.work_date.localeCompare(a.work_date));
}

/** Seats with nobody confirmed or asked yet (need an offer), and seats waiting on a crew answer. */
export function deskTotals(rows: DeskRow[]) {
  return { openSeats: rows.reduce((n, r) => n + r.open, 0), waiting: rows.reduce((n, r) => n + r.waiting, 0), needsAction: rows.filter((r) => r.open > 0).length };
}

/** Submitted hours for this labor org's crew only (production staff can also read hours of outside providers' crew). */
export function hoursToReview(rows: DeskHours[], laborOrg: string) {
  return rows.filter((h) => h.status === "submitted" && h.offers?.staffing_requests?.labor_org === laborOrg)
    .sort((a, b) => (a.submitted_at ?? "").localeCompare(b.submitted_at ?? ""));
}
