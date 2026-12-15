// Which shows get a "Save for offline" button: today and tomorrow only (the copy covers those two days), one per
// distinct show, soonest first. Crew: shows with a confirmed call. Staff: shows running today or starting tomorrow.
const addDay = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export function offlineShowsForCrew(rows: { event_id: string; status: string; date: string; title: string }[], today: string): { eventId: string; name: string }[] {
  const tomorrow = addDay(today, 1); const seen = new Map<string, { eventId: string; name: string; date: string }>();
  for (const r of rows) if (r.status === "confirmed" && (r.date === today || r.date === tomorrow) && !seen.has(r.event_id)) seen.set(r.event_id, { eventId: r.event_id, name: r.title, date: r.date });
  return [...seen.values()].sort((a, b) => a.date.localeCompare(b.date)).map(({ eventId, name }) => ({ eventId, name }));
}
export function offlineShowsForStaff(events: { id: string; name: string; start_date: string; end_date: string | null }[], today: string): { eventId: string; name: string }[] {
  const tomorrow = addDay(today, 1);
  return events.filter((e) => e.start_date <= tomorrow && (e.end_date ?? e.start_date) >= today)
    .sort((a, b) => a.start_date.localeCompare(b.start_date)).map((e) => ({ eventId: e.id, name: e.name }));
}
