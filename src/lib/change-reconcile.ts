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

// ---- Ledgers (four, never mixed; each shown only to its owner) -------------------------------------------------------
// 1 client revenue (planner + production): quote + approved changes, invoiced, paid (event_money, already shown).
// 2 production costs (production only): accepted rentals + labor invoices received.
// 3 labor-invoice comparison (production labor coordinators only, the only people RLS lets read labor invoices).
// 4 technician compensation (the labor company's admins only, never production or planner).
const c2 = (n: number) => Math.round(n * 100) / 100;
const BOOKED_RENTAL = ["accepted", "delivered", "returned"];
export type RentalIn = { status: string; quote_total: number | null };
export type InvLine = { offer_id?: string; hours?: number; qty?: number; amount?: number };
export type LaborInvIn = { id: string; number: string; status: string; total: number; lines: InvLine[] };

/** Ledger 2. `laborInvoices` is null when the viewer can't read labor invoices (not a labor coordinator): reported as
 *  hidden, never as $0. Rentals without a price are counted, not valued at zero. */
export function productionCosts(i: { rentals: RentalIn[]; laborInvoices: LaborInvIn[] | null }) {
  let rentals = 0, rentalsBooked = 0, rentalsUnpriced = 0;
  for (const r of i.rentals) {
    if (!BOOKED_RENTAL.includes(r.status)) continue;
    rentalsBooked++;
    if (r.quote_total == null) rentalsUnpriced++; else rentals += Number(r.quote_total);
  }
  const live = i.laborInvoices?.filter((v) => v.status !== "void") ?? null;
  const labor = live ? live.reduce((s, v) => s + Number(v.total), 0) : null;
  const laborOpen = live ? live.filter((v) => v.status === "sent").reduce((s, v) => s + Number(v.total), 0) : null;
  return { rentals: c2(rentals), rentalsBooked, rentalsUnpriced, labor: labor == null ? null : c2(labor), laborOpen: laborOpen == null ? null : c2(laborOpen),
    known: c2(rentals + (labor ?? 0)), complete: rentalsUnpriced === 0 && labor != null };
}

/** Ledger 3. Labor invoices vs the hours behind them. Per billed shift: the hours billed, the hours the labor company
 *  approved as worked NOW, and the hours the client approved for that position. Flags, never auto-corrects. */
export function laborInvoiceComparison(h: HoursInput, invoices: LaborInvIn[]) {
  const req = new Map(h.reqs.map((r) => [r.id, r]));
  const off = new Map(h.offers.map((o) => [o.id, o]));
  const worked = new Map<string, number>();
  for (const w of h.worked) if (w.status === "approved") worked.set(w.offer_id, (worked.get(w.offer_id) ?? 0) + (Number(w.hours) || 0));
  const seen = new Map<string, string>();
  let billedHours = 0, beyondClient = 0, minimumHours = 0, shifts = 0;
  const notApprovedNow: string[] = [], changedSince: string[] = [], duplicate: string[] = [], unknownShift: string[] = [];
  for (const v of invoices) {
    if (v.status === "void") continue;
    for (const l of v.lines ?? []) {
      if (!l.offer_id) continue;                                   // extra charges (parking etc.) aren't hours
      shifts++;
      const q = Number(l.qty) || 0, billedWorked = Number(l.hours) || 0; billedHours += q;
      if (q > billedWorked) minimumHours += q - billedWorked;      // minimum call applied by the labor company
      if (seen.has(l.offer_id)) duplicate.push(`${seen.get(l.offer_id)} + ${v.number}`); else seen.set(l.offer_id, v.number);
      const now = worked.get(l.offer_id);
      if (now === undefined) notApprovedNow.push(v.number);
      else if (Math.abs(now - billedWorked) > 0.01) changedSince.push(v.number);
      const o = off.get(l.offer_id), r = o && req.get(o.request_id);
      if (!o || !r) { unknownShift.push(v.number); continue; }
      const approvedScope = !r.change_id || h.approvedChanges.has(r.change_id);
      const covered = approvedScope ? Number(r.hours) || 0 : 0;
      if (q > covered) beyondClient += q - covered;
    }
  }
  const u = (a: string[]) => [...new Set(a)];
  return { shifts, billedHours: r1(billedHours), minimumHours: r1(minimumHours), beyondClient: r1(beyondClient),
    notApprovedNow: u(notApprovedNow), changedSince: u(changedSince), duplicate: u(duplicate), unknownShift: u(unknownShift) };
}

/** Ledger 4 (labor company admins only). What the company billed production for its crew vs what it owes the crew at
 *  the offer's pay rate. Shifts without a readable pay rate are counted and left out of the difference, never as $0. */
export function compensationLedger(i: { invoices: LaborInvIn[]; pay: { offer_id: string; pay_rate: number; pay_unit: string }[];
  worked: { offer_id: string; hours: number | null; status: string }[]; unbilled: { hours: number }[] }) {
  const pay = new Map(i.pay.map((p) => [p.offer_id, p]));
  const worked = new Map<string, number>();
  for (const w of i.worked) if (w.status === "approved") worked.set(w.offer_id, (worked.get(w.offer_id) ?? 0) + (Number(w.hours) || 0));
  let billed = 0, billedCrew = 0, crewPay = 0, other = 0, noPay = 0, shifts = 0;
  for (const v of i.invoices) {
    if (v.status === "void") continue;
    for (const l of v.lines ?? []) {
      const a = Number(l.amount) || 0; billed += a;
      if (!l.offer_id) { other += a; continue; }
      shifts++;
      const p = pay.get(l.offer_id), h = worked.get(l.offer_id) ?? Number(l.hours) ?? 0;
      if (!p || !(Number(p.pay_rate) > 0) || (p.pay_unit !== "hour" && p.pay_unit !== "day")) { noPay++; continue; }
      billedCrew += a; crewPay += p.pay_unit === "day" ? Number(p.pay_rate) : Number(p.pay_rate) * h;
    }
  }
  return { billed: c2(billed), billedCrew: c2(billedCrew), crewPay: c2(crewPay), difference: c2(billedCrew - crewPay), otherCharges: c2(other),
    shifts, noPay, unbilledShifts: i.unbilled.length, unbilledHours: r1(i.unbilled.reduce((s, u) => s + (Number(u.hours) || 0), 0)) };
}
