import type { SupabaseClient } from "@supabase/supabase-js";
import { fmtDate } from "@/app/Shell";
import { PIN_KINDS } from "@/lib/floor-plans";
import PlanUpload from "./PlanUpload";

// Room floor plans (feature "floor_plans", ships off; needs the run-of-show rooms). Fail-closed: nothing renders when the
// flag check is off or errors. Rows come through row-level security, so people see only rooms they may see. Files open
// through /events/<id>/plans/<plan>, which re-checks access and issues a fresh 120-second link per view.
type Room = { id: string; name: string };
type Plan = { id: string; room_id: string; title: string; version: number; status: string; is_current: boolean; published_at: string | null; mime: string };
type Pin = { plan_id: string; x: number; y: number; label: string; kind: string };
const where = (x: number, y: number) => `${Math.round(x * 100)}% across, ${Math.round(y * 100)}% down`;

export default async function FloorPlans({ sb, eventId, compact = false }: { sb: SupabaseClient; eventId: string; compact?: boolean }) {
  const on = await sb.rpc("feature_on", { p_key: "floor_plans" });
  if (on.error || on.data !== true) return null;
  const [roomsQ, plansQ] = await Promise.all([
    sb.from("event_rooms").select("id, name").eq("event_id", eventId).order("position"),
    sb.from("room_plans").select("id, room_id, title, version, status, is_current, published_at, mime").eq("event_id", eventId).in("status", ["published", "superseded"]).order("version", { ascending: false }),
  ]);
  const head = <div className="bh"><h2 id="fp-h">Floor plans</h2></div>;
  if (roomsQ.error || plansQ.error) return <section className="box sec" id="floor-plans" aria-labelledby="fp-h">{head}<div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load floor plans. Refresh the page to try again.</div></section>;
  const rooms = (roomsQ.data ?? []) as Room[]; const plans = (plansQ.data ?? []) as Plan[];
  const current = plans.filter((p) => p.is_current);
  const pinsQ = current.length && !compact ? await sb.from("room_plan_pins").select("plan_id, x, y, label, kind").in("plan_id", current.map((p) => p.id)) : { data: [], error: null };
  const pins = (pinsQ.data ?? []) as Pin[];
  const edit = compact ? new Map<string, boolean>() : new Map(await Promise.all(rooms.map(async (r) => [r.id, (await sb.rpc("plan_can_edit", { p_event: eventId, p_room: r.id })).data === true] as const)));
  if (compact && current.length === 0) return null;
  const href = (p: Plan) => `/events/${eventId}/plans/${p.id}`;
  return (
    <section className="box sec" id="floor-plans" data-testid="floor-plans" aria-labelledby="fp-h">
      {head}
      {rooms.length === 0 && <div className="empty">No rooms yet. Rooms are added in the run of show.</div>}
      {rooms.map((r) => {
        const cur = current.find((p) => p.room_id === r.id);
        const old = plans.filter((p) => p.room_id === r.id && !p.is_current);
        const mine = pins.filter((p) => cur && p.plan_id === cur.id);
        if (compact && !cur) return null;
        return (
          <div key={r.id} className="ros-room" data-testid="fp-room">
            <h3>{r.name}</h3>
            {cur ? (
              <div data-testid="fp-current">
                <p><a className="btn sm" href={href(cur)} target="_blank" rel="noopener noreferrer" data-testid="fp-open">Open {cur.title}</a>{" "}
                  <span className="small mut">Version {cur.version}{cur.published_at ? `, ${fmtDate(cur.published_at.slice(0, 10))}` : ""} · {cur.mime === "application/pdf" ? "PDF" : "Image"}</span></p>
                {mine.length > 0 && (
                  <div><h4 className="small">Marked on this plan</h4>
                    <ol className="small" data-testid="fp-pins">{mine.map((p, i) => <li key={i}><b>{p.label}</b> ({PIN_KINDS[p.kind] ?? "Note"}), {where(Number(p.x), Number(p.y))}</li>)}</ol></div>)}
              </div>
            ) : <p className="small mut">No floor plan for this room yet.</p>}
            {!compact && old.length > 0 && (
              <details><summary className="small">Earlier versions ({old.length})</summary>
                <ul className="small">{old.map((p) => <li key={p.id}><a href={href(p)} target="_blank" rel="noopener noreferrer">Version {p.version}: {p.title}</a></li>)}</ul></details>)}
            {edit.get(r.id) && <PlanUpload eventId={eventId} roomId={r.id} roomName={r.name} />}
          </div>);
      })}
      {!compact && <p className="small mut">Links to plan files work for two minutes after you open them.</p>}
    </section>
  );
}
