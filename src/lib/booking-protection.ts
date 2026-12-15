// Freelancer booking protection (read-only, ships disabled: booking_protection). Pure rules: before a freelancer answers
// an offer, show what it would clash with among their OWN calls and availability. The server still decides nothing
// differently; these are warnings. (The labor company's crew suggestions already flag same-day bookings.)
export type Call = { key: string; title: string; date: string; time: string | null; hours: number | null; status: string };
export type Clash = { kind: "overlap" | "tight" | "unavailable" | "limited" | "also-offered"; with?: { title: string; date: string; time: string | null; hours: number | null }; gapMin?: number };

const DAY = 1440;
const dayNo = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
/** A call as minutes on a continuous clock (so overnight calls cross midnight correctly). Unknown time: whole day. */
export function span(c: { date: string; time: string | null; hours: number | null }): { start: number; end: number; known: boolean } {
  const base = dayNo(c.date) * DAY;
  if (!c.time) return { start: base, end: base + DAY, known: false };
  const [h, m] = c.time.split(":").map(Number);
  const start = base + (h || 0) * 60 + (m || 0);
  return { start, end: start + Math.max(0, Math.round((Number(c.hours) || 0) * 60)), known: true };
}
export const TIGHT_MIN = 60;   // less than an hour between calls is flagged as tight (travel, meals)

/** Clashes for one offer waiting for an answer, against the person's confirmed calls, other open offers and the
 *  availability they set (unavailable / limited dates). Soonest clash first. */
export function clashesFor(offer: Call, mine: Call[], availability: Map<string, string>): Clash[] {
  const out: Clash[] = []; const o = span(offer);
  for (const c of mine) {
    if (c.key === offer.key || (c.status !== "confirmed" && c.status !== "sent" && c.status !== "change")) continue;
    const s = span(c); const w = { title: c.title, date: c.date, time: c.time, hours: c.hours };
    const booked = c.status === "confirmed" || c.status === "change";
    if (o.start < s.end && s.start < o.end) out.push({ kind: booked ? "overlap" : "also-offered", with: w });
    else if (booked && o.known && s.known) {
      const gap = o.start >= s.end ? o.start - s.end : s.start - o.end;
      if (gap < TIGHT_MIN) out.push({ kind: "tight", with: w, gapMin: gap });
    }
  }
  // Every calendar day the offer touches (an overnight call touches two).
  for (let d = Math.floor(o.start / DAY); d <= Math.floor((o.end - 1) / DAY); d++) {
    const iso = new Date(d * 86_400_000).toISOString().slice(0, 10); const k = availability.get(iso);
    if (k === "unavailable" || k === "limited") out.push({ kind: k, with: { title: "", date: iso, time: null, hours: null } });
  }
  const rank = { overlap: 0, unavailable: 1, tight: 2, "also-offered": 3, limited: 4 } as const;
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || (a.with?.date ?? "").localeCompare(b.with?.date ?? ""));
}

export function clashText(c: Clash, fmt: (d: string) => string, fmtT: (t: string) => string): string {
  const w = c.with; const when = w ? `${fmt(w.date)}${w.time ? ` ${fmtT(w.time)}` : ""}` : "";
  switch (c.kind) {
    case "overlap": return `Overlaps your booked call: ${w!.title}, ${when}`;
    case "also-offered": return `Overlaps another offer you haven't answered: ${w!.title}, ${when}`;
    case "tight": return `Only ${c.gapMin} min between this and your booked call: ${w!.title}, ${when}`;
    case "unavailable": return `You marked ${fmt(w!.date)} as unavailable`;
    case "limited": return `You marked ${fmt(w!.date)} as limited availability`;
  }
}

/** How long an offer has been waiting (for "Sent 3 days ago"); null when unknown. */
export function waitingFor(sentAt: string | null, nowMs: number): string | null {
  if (!sentAt) return null; const ms = nowMs - Date.parse(sentAt); if (!Number.isFinite(ms) || ms < 0) return null;
  const h = Math.floor(ms / 3_600_000); if (h < 1) return "Sent just now"; if (h < 24) return `Sent ${h} h ago`;
  const d = Math.floor(h / 24); return `Sent ${d} day${d === 1 ? "" : "s"} ago`;
}
