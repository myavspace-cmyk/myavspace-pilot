// Room details (read-only, first slice): groups the show's crew positions by room from what each role can already read.
// Today a room is the free-text room on a position; the structured model (rooms, run of show, cues, floor plans) is
// proposed in docs/plans/rooms-run-of-show-proposal.md and needs a reviewed migration.
export type RoomInput = {
  role: "planner" | "production" | "labor";
  reqs: { id: string; position: string; work_date: string; call_time: string; hours: number; headcount: number; status: string; room: string | null }[];
  offers: { request_id: string; status: string; location: string | null }[];   // planners: pass [] (they can't read bookings)
};
export type Room = { name: string; positions: { id: string; position: string; date: string; call: string; need: number; have: number }[];
  need: number; have: number; dates: string[]; callLocations: string[]; ready: boolean;
  /** Crew on site per day, from position call times and hours: first call to last wrap (read-only, derived). */
  windows: { date: string; firstCall: string; lastWrap: string; overnight: boolean }[] };
export type RoomSummary = { rooms: Room[]; unassigned: number; unit: "confirmed" | "positions";
  /** Room names that are probably the same room spelled differently ("Ballroom-A" / "Ballroom A"). */
  similar: string[][] };

const norm = (s: string | null) => (s ?? "").trim().replace(/\s+/g, " ");
const toMin = (t: string) => { const [h, m] = (t ?? "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** Distinct room names on a show, for suggestions in room inputs (keeps spelling consistent). */
export function roomNames(reqs: { room: string | null }[]): string[] {
  const m = new Map<string, string>();
  for (const n of reqs.map((r) => norm(r.room)).filter(Boolean)) if (!m.has(n.toLowerCase())) m.set(n.toLowerCase(), n);   // first spelling wins
  return [...m.values()].sort();
}
export function roomSummary(i: RoomInput): RoomSummary {
  const plan = i.role === "planner";
  const conf = new Map<string, number>(); const locs = new Map<string, Set<string>>();
  for (const o of i.offers) if (o.status === "confirmed") {
    conf.set(o.request_id, (conf.get(o.request_id) ?? 0) + 1);
    if (norm(o.location)) { if (!locs.has(o.request_id)) locs.set(o.request_id, new Set()); locs.get(o.request_id)!.add(norm(o.location)); }
  }
  const by = new Map<string, Room>(); let unassigned = 0;
  // Rooms are matched case-insensitively ("Ballroom A" = "ballroom a"); the first spelling seen is shown.
  for (const r of i.reqs.filter((x) => x.headcount > 0)) {
    const name = norm(r.room); if (!name) { unassigned += r.headcount; continue; }
    const k = name.toLowerCase(); if (!by.has(k)) by.set(k, { name, positions: [], need: 0, have: 0, dates: [], callLocations: [], ready: false, windows: [] });
    const room = by.get(k)!;
    const have = plan ? (r.status === "filled" ? r.headcount : 0) : Math.min(conf.get(r.id) ?? 0, r.headcount);
    room.positions.push({ id: r.id, position: r.position, date: r.work_date, call: r.call_time, need: r.headcount, have });
    room.need += r.headcount; room.have += have;
    if (!room.dates.includes(r.work_date)) room.dates.push(r.work_date);
    for (const l of locs.get(r.id) ?? []) if (!room.callLocations.some((x) => x.toLowerCase() === l.toLowerCase())) room.callLocations.push(l);
  }
  const hoursOf = new Map(i.reqs.map((r) => [r.id, Number(r.hours) || 0]));
  const rooms = [...by.values()].map((r) => ({ ...r, dates: r.dates.sort(), ready: r.have >= r.need,
    positions: r.positions.sort((a, b) => (a.date + a.call).localeCompare(b.date + b.call)),
    windows: r.dates.sort().map((d) => {
      const ps = r.positions.filter((p) => p.date === d);
      const starts = ps.map((p) => toMin(p.call)); const ends = ps.map((p) => toMin(p.call) + Math.round((hoursOf.get(p.id) ?? 0) * 60));
      const first = Math.min(...starts), last = Math.max(...ends);
      return { date: d, firstCall: fromMin(first), lastWrap: fromMin(last % 1440), overnight: last >= 1440 };
    }) })).sort((a, b) => a.name.localeCompare(b.name));
  // Probable duplicates: same letters and digits once spaces and punctuation are ignored.
  const groups = new Map<string, string[]>();
  for (const r of rooms) { const k = r.name.toLowerCase().replace(/[^a-z0-9]/g, ""); if (k) groups.set(k, [...(groups.get(k) ?? []), r.name]); }
  return { rooms, unassigned, unit: plan ? "positions" : "confirmed", similar: [...groups.values()].filter((g) => g.length > 1) };
}
