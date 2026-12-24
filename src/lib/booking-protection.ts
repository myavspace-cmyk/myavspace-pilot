// Freelancer booking protection (read-only, ships disabled: booking_protection). Pure rules: before a freelancer answers
// an offer, show what it would clash with among their OWN calls and availability. The server still decides nothing
// differently; these are warnings. (The labor company's crew suggestions already flag same-day bookings.)
export type Call = { key: string; title: string; date: string; time: string | null; hours: number | null; status: string; tz?: string };
export type Clash = { kind: "overlap" | "tight" | "unavailable" | "limited" | "also-offered"; with?: { title: string; date: string; time: string | null; hours: number | null }; gapMin?: number };

export const PLATFORM_TZ = "America/Chicago";
const MIN = 60_000;
const addDay = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
function offsetMs(utc: number, tz: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(utc)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - utc;
}
/** A local wall-clock time in a time zone as an absolute instant (ms). DST: a time skipped by the spring-forward
 *  gap resolves forward (02:30 -> 03:30); an ambiguous fall-back time resolves to its first occurrence. */
export function zonedToUtc(date: string, time: string, tz = PLATFORM_TZ): number {
  const [h, m] = time.split(":").map(Number);
  const wall = Date.parse(`${date}T00:00:00Z`) + ((h || 0) * 60 + (m || 0)) * MIN;
  const first = wall - offsetMs(wall, tz);
  const second = wall - offsetMs(first, tz);
  if (second === first) return first;
  // Offsets disagree across the transition: pick the instant that maps back to the wall time, else the later one (gap).
  const back = (u: number) => u + offsetMs(u, tz) === wall;
  return back(Math.min(first, second)) ? Math.min(first, second) : back(Math.max(first, second)) ? Math.max(first, second) : Math.max(first, second);
}
/** Every instant a local wall-clock time can mean: [] in a spring-forward gap (the time doesn't exist), one normally,
 *  two in a fall-back hour (ambiguous). */
export function zonedCandidates(date: string, time: string, tz = PLATFORM_TZ): number[] {
  const [h, m] = time.split(":").map(Number);
  const wall = Date.parse(`${date}T00:00:00Z`) + ((h || 0) * 60 + (m || 0)) * MIN;
  const out = new Set<number>();
  for (const probe of [wall - 14 * 3_600_000, wall, wall + 14 * 3_600_000]) { const u = wall - offsetMs(probe, tz); if (u + offsetMs(u, tz) === wall) out.add(u); }
  return [...out].sort((a, b) => a - b);
}
/** A call as an absolute interval [start, end) in ms, in its event's time zone. Duration is elapsed time, so a call
 *  across a DST change still lasts its hours. Unknown call time: the whole local day (23 or 25 h on DST days). */
export function span(c: { date: string; time: string | null; hours: number | null; tz?: string }): { start: number; end: number; known: boolean } {
  const tz = c.tz || PLATFORM_TZ;
  if (!c.time) return { start: zonedToUtc(c.date, "00:00", tz), end: zonedToUtc(addDay(c.date, 1), "00:00", tz), known: false };
  // Conservative for conflict checks: an ambiguous fall-back time covers from its first possible start to its last
  // possible end; a time in the spring-forward gap (doesn't exist) is treated as the instant the clock jumps to.
  const c2 = zonedCandidates(c.date, c.time, tz), dur = Math.max(0, Math.round((Number(c.hours) || 0) * 60)) * MIN;
  const start = c2.length ? c2[0] : zonedToUtc(c.date, c.time, tz), lastStart = c2.length ? c2[c2.length - 1] : start;
  return { start, end: lastStart + dur, known: true };
}
export const TIGHT_MIN = 60;   // less than an hour between calls is flagged as tight (travel, meals)

/** Local calendar dates an interval touches in a time zone (for availability marks). */
function localDates(start: number, end: number, tz: string): string[] {
  const fmt = (u: number) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(u));
  const out: string[] = []; for (let d = fmt(start); d <= fmt(Math.max(start, end - 1)); d = addDay(d, 1)) out.push(d); return out;
}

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
      const gap = Math.round((o.start >= s.end ? o.start - s.end : s.start - o.end) / MIN);
      if (gap < TIGHT_MIN) out.push({ kind: "tight", with: w, gapMin: gap });
    }
  }
  // Every local calendar day the offer touches (an overnight call touches two), in the offer's time zone.
  for (const iso of localDates(o.start, o.end, offer.tz || PLATFORM_TZ)) {
    const k = availability.get(iso);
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
