import type { SupabaseClient } from "@supabase/supabase-js";
import { fmtDate } from "@/app/Shell";
import { formatRos } from "@/lib/ros";
import { importRosCsv, saveRosDay, saveRosRoom } from "./ros-actions";
import RosManage, { loadRosManage } from "./RosManage";

// Show page: rooms and their run of show (feature "ros", ships off). Fail-closed: if the flag check errors or is off,
// nothing renders. Rows come through row-level security, so each person sees only the rooms they may see.
type Room = { id: string; name: string; floor: string | null; ros_version: number };
type Item = { room_id: string; day: string; starts: string; ends: string | null; ends_next_day: boolean; start_fold: number; end_fold: number; kind: string; title: string; owner_position: string | null; notes: string | null; position: number };
const MAX_ROOMS = 100, MAX_ITEMS = 300;
const KIND: Record<string, string> = { segment: "", cue: "Cue", break: "Break", doors: "Doors", rehearsal: "Rehearsal", load_in: "Load-in", strike: "Strike" };
const t12 = (x: string) => { const [h, m] = x.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

export default async function RunOfShow({ sb, eventId, start, end, selRoom, selDay }: { sb: SupabaseClient; eventId: string; start: string; end: string; selRoom?: string; selDay?: string }) {
  const on = await sb.rpc("feature_on", { p_key: "ros" });
  if (on.error || on.data !== true) return null;
  const days: string[] = []; for (let d = new Date(`${start}T12:00:00Z`); d.toISOString().slice(0, 10) <= end; d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
  const day = selDay && days.includes(selDay) ? selDay : days[0];
  const [roomsQ, tzQ, addQ] = await Promise.all([
    sb.from("event_rooms").select("id, name, floor, ros_version", { count: "exact" }).eq("event_id", eventId).order("position").limit(MAX_ROOMS),
    sb.rpc("ros_event_tz", { p_event: eventId }),
    sb.rpc("ros_can_edit", { p_event: eventId, p_room: null }),
  ]);
  const rooms0 = (roomsQ.data ?? []) as Room[];
  // The editor replaces a whole room-day, so each room's selected day is loaded COMPLETELY (one query per room, under the
  // 300-item cap and the API row limit). If a load is short of its exact count, editing that room is switched off.
  const perRoom = await Promise.all(rooms0.map((r) => sb.from("ros_items")
    .select("room_id, day, starts, ends, ends_next_day, start_fold, end_fold, kind, title, owner_position, notes, position", { count: "exact" })
    .eq("event_id", eventId).eq("room_id", r.id).eq("day", day).order("position").limit(MAX_ITEMS + 1)));
  const itemsErr = perRoom.some((q) => q.error);
  const truncated = new Set(rooms0.filter((_, i) => { const q = perRoom[i]; const n = (q.data ?? []).length; return n > MAX_ITEMS || (q.count ?? n) > n; }).map((r) => r.id));
  if (roomsQ.error || itemsErr) return <section className="box sec" id="run-of-show"><div className="bh"><h2>Run of show</h2></div><div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load the run of show. Refresh the page to try again.</div></section>;
  const rooms = rooms0;
  const manage = addQ.data === true && rooms0.length > 0 ? await loadRosManage(sb, eventId) : null;
  const moreRooms = (roomsQ.count ?? rooms.length) > rooms.length;
  const edit = new Map(await Promise.all(rooms.map(async (r) => [r.id, (await sb.rpc("ros_can_edit", { p_event: eventId, p_room: r.id })).data === true] as const)));
  const tz = (tzQ.data as string | null) ?? "the show's time zone";
  return (
    <section className="box sec" id="run-of-show" data-testid="run-of-show" aria-labelledby="ros-h">
      <div className="bh"><h2 id="ros-h">Run of show</h2><span className="small mut">Times in {tz}</span></div>
      <nav className="tabs" aria-label="Show days">{days.map((d) => <a key={d} href={`?day=${d}#run-of-show`} className={d === day ? "on" : ""} aria-current={d === day ? "true" : undefined}>{fmtDate(d)}</a>)}</nav>
      {rooms.length === 0 && <div className="empty">No rooms yet.{addQ.data === true ? " Add the first room below." : ""}</div>}
      {rooms.map((r, idx) => {
        const list = ((perRoom[idx].data ?? []) as Item[]).filter((i) => i.room_id === r.id && i.day === day).sort((a, b) => a.position - b.position);
        return (
          <div key={r.id} className="ros-room" data-testid="ros-room" id={`room-${r.id}`}>
            <h3>{r.name}{r.floor ? <span className="small mut"> · {r.floor}</span> : null}</h3>
            {list.length === 0 ? <p className="small mut">Nothing scheduled in this room on {fmtDate(day)}.</p> : (
              <table className="stack ros-table"><thead><tr><th>Time</th><th>What</th><th>Who</th></tr></thead>
                <tbody>{list.map((i, n) => <tr key={n} data-testid="ros-item"><td data-l="Time">{t12(i.starts)}{i.start_fold ? " (2nd)" : ""}{i.ends ? `–${t12(i.ends)}${i.ends_next_day ? " (next day)" : ""}` : ""}</td>
                  <td data-l="What"><b>{i.title}</b>{KIND[i.kind] && <span className="chip">{KIND[i.kind]}</span>}{i.notes && <div className="small mut">{i.notes}</div>}</td><td data-l="Who">{i.owner_position ?? "—"}</td></tr>)}</tbody></table>)}
            {truncated.has(r.id) && <div className="flash err" role="alert" data-testid="ros-truncated">Not every item for this room loaded, so editing is off. Refresh the page.</div>}
            {edit.get(r.id) && !truncated.has(r.id) && (
              <details className="ros-edit" open={selRoom === r.id}>
                <summary className="btn sm">Edit {r.name} on {fmtDate(day)}</summary>
                <form action={saveRosDay} className="grid" style={{ gap: 6, marginTop: 8 }}>
                  <input type="hidden" name="event" value={eventId} /><input type="hidden" name="room" value={r.id} /><input type="hidden" name="day" value={day} /><input type="hidden" name="version" value={r.ros_version} />
                  <label className="f">One item per line: <code>09:00-10:30 Opening keynote #segment @A1 // notes</code>. Add <code>+</code> after the end time if it ends the next day.
                    <textarea name="items" rows={8} defaultValue={formatRos(list)} data-testid="ros-editor" /></label>
                  <div><button className="btn sm pri" data-testid="ros-save">Save {fmtDate(day)}</button></div>
                </form>
                <form action={importRosCsv} className="inl" data-testid="ros-csv" style={{ marginTop: 8 }}>
                  <input type="hidden" name="event" value={eventId} /><input type="hidden" name="room" value={r.id} /><input type="hidden" name="day" value={day} /><input type="hidden" name="version" value={r.ros_version} />
                  <label className="f">Import CSV (start, end, title, type, owner, notes)<input type="file" name="file" accept=".csv,text/csv" required /></label>
                  <label className="small"><input type="checkbox" name="confirm" /> Replace {fmtDate(day)}</label>
                  <button className="btn sm">Import</button>
                </form>
              </details>)}
          </div>);
      })}
      {moreRooms && <p className="small mut" data-testid="ros-more-rooms">Showing the first {MAX_ROOMS} rooms.</p>}
      <p className="small"><a href={`/events/${eventId}/run-of-show?day=${day}`} target="_blank" rel="noopener noreferrer" data-testid="ros-print">Printable run of show for {fmtDate(day)}</a></p>
      {manage && <RosManage eventId={eventId} rooms={rooms} tz={(tzQ.data as string | null) ?? null} data={manage} />}
      {addQ.data === true && (
        <form action={saveRosRoom} className="inl" data-testid="ros-add-room">
          <input type="hidden" name="event" value={eventId} />
          <label className="f">Room<input name="name" required maxLength={80} placeholder="e.g. Ballroom B" /></label>
          <label className="f short">Floor<input name="floor" maxLength={40} /></label>
          <button className="btn sm">Add room</button>
        </form>)}
    </section>
  );
}
