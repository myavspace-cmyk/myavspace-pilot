import type { SupabaseClient } from "@supabase/supabase-js";
import { fmtDate } from "@/app/Shell";
import { assignRoom, deleteRoom, renameRoom, setSharing, setTimeZone } from "./ros-actions";

// Run of show management (feature "ros", ships off): rename/remove rooms, put crew positions in rooms, share with the
// planner or labor companies on the show, and the show's time zone. Shown only to people who can manage the show;
// every action is re-checked in the database (production staff / production admin, same show, audit).
type Room = { id: string; name: string; floor: string | null; ros_version: number };
const ZONES = (() => { try { return Intl.supportedValuesOf("timeZone"); } catch { return ["America/Chicago", "America/New_York", "America/Denver", "America/Los_Angeles", "UTC"]; } })();

export type ManageData = { reqs: { id: string; position: string; work_date: string; room_id: string | null; labor_org: string | null }[]; reqErr: boolean;
  orgIds: string[]; names: [string, string][]; access: { org_id: string; room_id: string | null; level: string }[] };

/** Loaded by the run-of-show section (so this panel renders synchronously). RLS limits what comes back. */
export async function loadRosManage(sb: SupabaseClient, eventId: string): Promise<ManageData> {
  const [reqQ, evQ, accQ] = await Promise.all([
    sb.from("staffing_requests").select("id, position, work_date, room_id, labor_org").eq("event_id", eventId).order("work_date").order("position").limit(500),
    sb.from("events").select("planner_org").eq("id", eventId).maybeSingle(),
    sb.from("ros_access").select("org_id, room_id, level").eq("event_id", eventId),
  ]);
  const reqs = (reqQ.data ?? []) as ManageData["reqs"];
  const orgIds = [...new Set([(evQ.data as { planner_org?: string } | null)?.planner_org, ...reqs.map((r) => r.labor_org)].filter(Boolean))] as string[];
  const namesQ = orgIds.length ? await sb.from("orgs").select("id, name").in("id", orgIds) : { data: [], error: null };
  return { reqs, reqErr: !!reqQ.error, orgIds, names: ((namesQ.data ?? []) as { id: string; name: string }[]).map((o) => [o.id, o.name]), access: (accQ.data ?? []) as ManageData["access"] };
}

export default function RosManage({ eventId, rooms, tz, data }: { eventId: string; rooms: Room[]; tz: string | null; data: ManageData }) {
  const { reqs, orgIds, access } = data; const names = new Map(data.names);
  const roomName = (id: string | null) => (id ? rooms.find((r) => r.id === id)?.name ?? "a removed room" : "All rooms");
  const H = <input type="hidden" name="event" value={eventId} />;
  const versions = JSON.stringify(Object.fromEntries(rooms.map((r) => [r.id, r.ros_version])));
  return (
    <details className="ros-edit" data-testid="ros-manage"><summary className="btn sm">Manage rooms, crew and sharing</summary>
      <h3 className="small" style={{ marginTop: 12 }}>Rooms</h3>
      {rooms.map((r) => (
        <div key={r.id} className="inl" data-testid="ros-room-manage">
          <form action={renameRoom} className="inl">{H}<input type="hidden" name="room" value={r.id} />
            <label className="f">Name<input name="name" defaultValue={r.name} required maxLength={80} /></label>
            <label className="f short">Floor<input name="floor" defaultValue={r.floor ?? ""} maxLength={40} /></label><button className="btn sm">Save</button></form>
          <form action={deleteRoom} className="inl">{H}<input type="hidden" name="room" value={r.id} />
            <label className="small"><input type="checkbox" name="confirm" /> Remove {r.name} and its run of show</label>
            <label className="small"><input type="checkbox" name="detach" /> also clear crew assignments</label><button className="btn sm">Remove</button></form>
        </div>))}
      <h3 className="small" style={{ marginTop: 12 }}>Crew positions by room</h3>
      {data.reqErr ? <div className="flash err" role="alert">Couldn&apos;t load crew positions.</div> : reqs.length === 0 ? <p className="small mut">No crew positions yet.</p> : (
        <table className="stack"><thead><tr><th>Position</th><th>Day</th><th>Room</th></tr></thead><tbody>{reqs.map((q) => (
          <tr key={q.id} data-testid="ros-assign"><td data-l="Position">{q.position}</td><td data-l="Day">{fmtDate(q.work_date)}</td>
            <td data-l="Room"><form action={assignRoom} className="inl">{H}<input type="hidden" name="request" value={q.id} />
              <select name="room" defaultValue={q.room_id ?? ""} aria-label={`Room for ${q.position} on ${fmtDate(q.work_date)}`}><option value="">No room</option>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
              <button className="btn sm">Set</button></form></td></tr>))}</tbody></table>)}
      <h3 className="small" style={{ marginTop: 12 }}>Sharing (production admins)</h3>
      {access.length > 0 && <ul className="small" data-testid="ros-access">{access.map((a, i) => <li key={i}>{names.get(a.org_id) ?? "A company"}: {a.level === "editor" ? "can edit" : "can view"} · {roomName(a.room_id)}</li>)}</ul>}
      {orgIds.length === 0 ? <p className="small mut">No planner or labor company on this show yet.</p> : (
        <form action={setSharing} className="inl" data-testid="ros-share">{H}
          <label className="f">Company<select name="org" required>{orgIds.map((o) => <option key={o} value={o}>{names.get(o) ?? o}</option>)}</select></label>
          <label className="f">Rooms<select name="room"><option value="">All rooms</option>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <label className="f">Access<select name="level"><option value="viewer">Can view</option><option value="editor">Can edit</option><option value="">Remove</option></select></label>
          <button className="btn sm">Save sharing</button></form>)}
      <h3 className="small" style={{ marginTop: 12 }}>Time zone (production admins)</h3>
      <form action={setTimeZone} className="inl" data-testid="ros-tz">{H}<input type="hidden" name="versions" value={versions} />
        <label className="f">Time zone<select name="tz" defaultValue={tz ?? "America/Chicago"}>{ZONES.map((z) => <option key={z} value={z}>{z}</option>)}</select></label>
        <label className="small"><input type="checkbox" name="confirm" /> Keep every item&apos;s clock time in the new zone</label>
        <button className="btn sm">Change time zone</button></form>
    </details>
  );
}
