// Production company dashboard: pure rules (no data access), so they can be unit-tested.
// Everything here works on rows the signed-in member can already read through row-level security.

export type ProdEvent = { id: string; name: string; venue: string | null; city: string | null; start_date: string; end_date: string; status: string; production_org: string };
export type ProdReq = { id: string; event_id: string; position: string; work_date: string; call_time: string | null; headcount: number; status: string; labor_org: string | null };
export type ProdOffer = { request_id: string; status: string };
export type ProdQuote = { id: string; event_id: string; title: string; amount: number; status: string };

/** Production office staff of a production company get the production dashboard. Freelancers who also belong to a company
 *  (dual-role) and in-house technicians keep the existing shared home: their redesign is pending a product decision. */
export function isProductionMember(s: { isFreelancer: boolean; memberships: { org_id: string; orgs: { kind: string } | null }[]; membershipsError?: boolean }) {
  const m = s.memberships[0];
  return !s.membershipsError && !s.isFreelancer && m?.orgs?.kind === "production" ? m.org_id : null;
}

export function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Shows this company produces that are running now or start within `days` (inclusive), soonest first. */
export function upcomingShows(events: ProdEvent[], orgId: string, today: string, days = 14) {
  const until = addDays(today, days);
  return events.filter((e) => e.production_org === orgId && e.end_date >= today && e.start_date <= until)
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.name.localeCompare(b.name));
}

/** Shows that ended in the last `days` days: ready to wrap (hours, billing, recap). Most recent first. */
export function recentWraps(events: ProdEvent[], orgId: string, today: string, days = 30) {
  const from = addDays(today, -days);
  return events.filter((e) => e.production_org === orgId && e.end_date < today && e.end_date >= from)
    .sort((a, b) => b.end_date.localeCompare(a.end_date));
}

/** Confirmed crew per staffing request. */
function confirmedBy(offers: ProdOffer[]) {
  const n = new Map<string, number>();
  offers.forEach((o) => { if (o.status === "confirmed") n.set(o.request_id, (n.get(o.request_id) ?? 0) + 1); });
  return n;
}

export type Gap = ProdReq & { confirmed: number; open: number; stage: "not_routed" | "with_labor" };
/** Positions still short of crew from today on. A request marked filled is never a gap. "not_routed": still a draft
 *  (nobody has been asked); "with_labor": routed to a labor department or provider who is finding crew. */
export function staffingGaps(reqs: ProdReq[], offers: ProdOffer[], today: string): Gap[] {
  const c = confirmedBy(offers);
  return reqs.filter((r) => r.work_date >= today && r.status !== "filled")
    .map((r) => { const confirmed = Math.min(c.get(r.id) ?? 0, r.headcount); return { ...r, confirmed, open: r.headcount - confirmed, stage: (r.status === "draft" ? "not_routed" : "with_labor") as Gap["stage"] }; })
    .filter((g) => g.open > 0)
    .sort((a, b) => a.work_date.localeCompare(b.work_date) || ((a.call_time == null ? 1 : 0) - (b.call_time == null ? 1 : 0) || (a.call_time ?? "").localeCompare(b.call_time ?? "")));
}

/** Crew confirmed vs needed for one show (filled requests count as fully staffed). */
export function crewCount(eventId: string, reqs: ProdReq[], offers: ProdOffer[]) {
  const c = confirmedBy(offers);
  let need = 0, have = 0;
  reqs.filter((r) => r.event_id === eventId).forEach((r) => { need += r.headcount; have += r.status === "filled" ? r.headcount : Math.min(c.get(r.id) ?? 0, r.headcount); });
  return { need, have };
}

/** Quotes waiting on the client (sent, or changes requested) and drafts not sent yet. */
export function quotePipeline(quotes: ProdQuote[]) {
  return { awaiting: quotes.filter((q) => q.status === "sent" || q.status === "changes"), drafts: quotes.filter((q) => q.status === "draft") };
}
