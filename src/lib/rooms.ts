// Room details (read-only, first slice): groups the show's crew positions by room from what each role can already read.
// Today a room is the free-text room on a position; the structured model (rooms, run of show, cues, floor plans) is
// proposed in docs/plans/rooms-run-of-show-proposal.md and needs a reviewed migration.
export type RoomInput = {
  role: "planner" | "production" | "labor";
  reqs: { id: string; position: string; work_date: string; call_time: string; hours: number; headcount: number; status: string; room: string | null }[];
  offers: { request_id: string; status: string; location: string | null }[];   // planners: pass [] (they can't read bookings)
};
export type Room = { name: string; positions: { id: string; position: string; date: string; call: string; need: number; have: number }[];
  need: number; have: number; dates: string[]; callLocations: string[]; ready: boolean };
export type RoomSummary = { rooms: Room[]; unassigned: number; unit: "confirmed" | "positions" };

const norm = (s: string | null) => (s ?? "").trim().replace(/\s+/g, " ");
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
    const k = name.toLowerCase(); if (!by.has(k)) by.set(k, { name, positions: [], need: 0, have: 0, dates: [], callLocations: [], ready: false });
    const room = by.get(k)!;
    const have = plan ? (r.status === "filled" ? r.headcount : 0) : Math.min(conf.get(r.id) ?? 0, r.headcount);
    room.positions.push({ id: r.id, position: r.position, date: r.work_date, call: r.call_time, need: r.headcount, have });
    room.need += r.headcount; room.have += have;
    if (!room.dates.includes(r.work_date)) room.dates.push(r.work_date);
    for (const l of locs.get(r.id) ?? []) if (!room.callLocations.some((x) => x.toLowerCase() === l.toLowerCase())) room.callLocations.push(l);
  }
  const rooms = [...by.values()].map((r) => ({ ...r, dates: r.dates.sort(), ready: r.have >= r.need,
    positions: r.positions.sort((a, b) => (a.date + a.call).localeCompare(b.date + b.call)) })).sort((a, b) => a.name.localeCompare(b.name));
  return { rooms, unassigned, unit: plan ? "positions" : "confirmed" };
}
