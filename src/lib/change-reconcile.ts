// Change-order and billing reconciliation (read-only, ships disabled: change_reconciliation). Pure rules over records the
// viewer can already read. Nothing is stored or priced automatically: this shows what changed and what isn't covered.
export type Line = { label: string; qty: number; rate: number };
export type LineDiff = { label: string; kind: "added" | "removed" | "changed"; before?: Line; after?: Line; amountDelta: number };
const key = (l: string) => l.trim().toLowerCase().replace(/\s+/g, " ");
const amt = (l?: Line) => (l ? Math.round(Number(l.qty) * Number(l.rate) * 100) / 100 : 0);

/** Line-by-line difference between two revisions of a change order, matched by item name (case- and space-insensitive). */
export function revisionDiff(prev: { lines: Line[]; total: number }, cur: { lines: Line[]; total: number }): { lines: LineDiff[]; totalDelta: number } {
  const a = new Map(prev.lines.map((l) => [key(l.label), l])), b = new Map(cur.lines.map((l) => [key(l.label), l]));
  const out: LineDiff[] = [];
  for (const [k, l] of b) {
    const p = a.get(k);
    if (!p) out.push({ label: l.label, kind: "added", after: l, amountDelta: amt(l) });
    else if (Number(p.qty) !== Number(l.qty) || Number(p.rate) !== Number(l.rate)) out.push({ label: l.label, kind: "changed", before: p, after: l, amountDelta: Math.round((amt(l) - amt(p)) * 100) / 100 });
  }
  for (const [k, l] of a) if (!b.has(k)) out.push({ label: l.label, kind: "removed", before: l, amountDelta: -amt(l) });
  return { lines: out, totalDelta: Math.round((Number(cur.total) - Number(prev.total)) * 100) / 100 };
}

export type HoursInput = {
  reqs: { id: string; hours: number; change_id: string | null }[];
  offers: { id: string; request_id: string; status: string; hours: number | null; confirmed_hours: number | null }[];
  worked: { offer_id: string; hours: number | null; status: string }[];
  approvedChanges: Set<string>;
};
export type HoursRecon = {
  bookedCrew: number;          // confirmed bookings with a readable position
  scheduled: number;           // hours as the positions were requested (quote scope or change-order scope)
  clientApproved: number;      // billable hours the CLIENT approved: requested hours of positions in the approved quote
                               // scope, plus requested hours of positions created by approved change orders (each counted once)
  coveredByChanges: number;    // the part of clientApproved that comes from approved change orders
  callChangeExtra: number;     // hours added by call changes beyond the requested hours, on ANY position: not client-approved
  booked: number;              // hours booked now (after call changes)
  workedApproved: number;      // hours the crew's company approved as worked (technician pay basis, not client billing)
  workedPending: number; workedReturned: number;
  beyondBooked: number;        // company-approved worked hours above what was booked
  missing: number;             // confirmed bookings whose position couldn't be read (excluded, reported)
};
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Crew hours for production. Three different things, never mixed:
 *  - client-approved billable hours (quote scope + approved change orders), which the client can be invoiced for;
 *  - booked hours, which can exceed that through call changes (needs client approval first);
 *  - worked hours approved by the crew's company, which drive technician pay, not client billing.
 *  A change-order position is covered only for the hours the change priced; call-change hours on it are extra. */
export function hoursReconciliation(i: HoursInput): HoursRecon {
  const req = new Map(i.reqs.map((r) => [r.id, r]));
  let scheduled = 0, booked = 0, callChangeExtra = 0, covered = 0, clientApproved = 0, n = 0, missing = 0;
  const bookedBy = new Map<string, number>();
  for (const o of i.offers) {
    if (o.status !== "confirmed") continue;
    const r = req.get(o.request_id); if (!r) { missing++; continue; }
    const planned = Number(r.hours) || 0, now = Number(o.confirmed_hours ?? o.hours ?? r.hours) || 0;
    n++; scheduled += planned; booked += now; bookedBy.set(o.id, now);
    const fromChange = !!r.change_id;
    const approvedScope = !fromChange || i.approvedChanges.has(r.change_id!);   // declined/pending change positions aren't client-approved
    if (approvedScope) { clientApproved += planned; if (fromChange) covered += planned; }
    if (now > planned) callChangeExtra += now - planned;
  }
  let workedApproved = 0, workedPending = 0, workedReturned = 0, beyond = 0;
  for (const w of i.worked) {
    const h = Number(w.hours) || 0;
    if (w.status === "approved") { workedApproved += h; const b = bookedBy.get(w.offer_id); if (b !== undefined && h > b) beyond += h - b; }
    else if (w.status === "submitted") workedPending += h;
    else if (w.status === "correction") workedReturned += h;
  }
  return { bookedCrew: n, scheduled: r1(scheduled), clientApproved: r1(clientApproved), coveredByChanges: r1(covered), callChangeExtra: r1(callChangeExtra),
    booked: r1(booked), workedApproved: r1(workedApproved), workedPending: r1(workedPending), workedReturned: r1(workedReturned), beyondBooked: r1(beyond), missing };
}
