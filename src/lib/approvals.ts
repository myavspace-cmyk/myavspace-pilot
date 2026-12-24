// Change-order approvals list (planner, phone-first). Pure: pairs each change waiting on the planner with its latest
// revision. The server (respond_change) still enforces planner-only, "waiting" status and latest revision.
export type ChangeRow = { id: string; event_id: string; title: string; details: string | null; status: string; created_at: string;
  events: { name: string; start_date: string } | { name: string; start_date: string }[] | null };
export type RevRow = { change_id: string; rev_no: number; lines: { label: string; qty: number; rate: number }[]; subtotal: number; tax_rate: number;
  total: number; crew_need: string | null; impact: string | null; created_at: string };
export type Card = { change: ChangeRow; event: { name: string; start_date: string } | null; rev: RevRow };

export function approvalCards(changes: ChangeRow[], revs: RevRow[]): { cards: Card[]; missingRevision: number } {
  const latest = new Map<string, RevRow>();
  for (const r of revs) { const cur = latest.get(r.change_id); if (!cur || r.rev_no > cur.rev_no) latest.set(r.change_id, r); }
  const cards: Card[] = []; let missingRevision = 0;
  for (const c of changes) {
    if (c.status !== "proposed") continue;
    const rev = latest.get(c.id); if (!rev) { missingRevision++; continue; }
    cards.push({ change: c, event: Array.isArray(c.events) ? c.events[0] ?? null : c.events, rev });
  }
  // Soonest show first, then oldest request: what needs an answer first.
  cards.sort((a, b) => (a.event?.start_date ?? "9999").localeCompare(b.event?.start_date ?? "9999") || a.change.created_at.localeCompare(b.change.created_at));
  return { cards, missingRevision };
}

// Turns the server's refusals into what actually happened. A double tap or a second device answering first leaves the
// change already decided: that's not an error for the person, so say what the result was.
export const STATUS_WORD: Record<string, string> = { approved: "approved", declined: "declined", revisions: "sent back for revisions", requested: "sent back for revisions" };
export function explainAnswer(error: string | null, currentStatus: string | null, act: string): { kind: "msg" | "err"; text: string } {
  if (!error) return { kind: "msg", text: act === "approve" ? "Change approved." : act === "decline" ? "Change declined." : "Revisions requested." };
  if (/no revision waiting/i.test(error) && currentStatus && STATUS_WORD[currentStatus])
    return { kind: "msg", text: `Already answered: this change was ${STATUS_WORD[currentStatus]}. Nothing else was changed.` };
  if (/replaced by revision/i.test(error)) return { kind: "err", text: `${error} Its new price is shown below.` };
  return { kind: "err", text: error };
}
