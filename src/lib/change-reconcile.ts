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
  bookedCrew: number;          // confirmed bookings
  scheduled: number;           // their hours as the positions were requested
  callChangeExtra: number;     // added by accepted call changes on positions NOT created by an approved change order
  coveredByChanges: number;    // hours on positions created by approved change orders (already priced)
  booked: number;              // hours actually booked now (after call changes)
  workedApproved: number; workedPending: number;
  beyondBooked: number;        // approved worked hours above what was booked (offers with approved hours only)
};
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Crew hours: as requested, as booked after call changes, as worked. Production only (RLS: call changes and hours). */
export function hoursReconciliation(i: HoursInput): HoursRecon {
  const req = new Map(i.reqs.map((r) => [r.id, r]));
  let scheduled = 0, booked = 0, callChangeExtra = 0, covered = 0, n = 0;
  const bookedBy = new Map<string, number>();
  for (const o of i.offers) {
    if (o.status !== "confirmed") continue; const r = req.get(o.request_id); if (!r) continue;
    const planned = Number(r.hours) || 0, now = Number(o.confirmed_hours ?? o.hours ?? r.hours) || 0;
    n++; scheduled += planned; booked += now; bookedBy.set(o.id, now);
    if (r.change_id && i.approvedChanges.has(r.change_id)) covered += now;
    else if (now > planned) callChangeExtra += now - planned;
  }
  let workedApproved = 0, workedPending = 0, beyond = 0;
  for (const w of i.worked) {
    const h = Number(w.hours) || 0;
    if (w.status === "approved") { workedApproved += h; const b = bookedBy.get(w.offer_id); if (b !== undefined && h > b) beyond += h - b; }
    else if (w.status === "submitted") workedPending += h;
  }
  return { bookedCrew: n, scheduled: r1(scheduled), callChangeExtra: r1(callChangeExtra), coveredByChanges: r1(covered), booked: r1(booked),
    workedApproved: r1(workedApproved), workedPending: r1(workedPending), beyondBooked: r1(beyond) };
}
