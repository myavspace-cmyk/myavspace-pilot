import { fmtDate, fmtTime } from "@/app/Shell";
import type { RoomSummary } from "@/lib/rooms";

// Rooms panel (read-only): crew per room and whether each room's crew is in place. Ships disabled (room_details).
export default function Rooms({ s, error }: { s: RoomSummary | null; error: boolean }) {
  if (error) return <div className="flash err small" role="alert" data-testid="rooms-error">Rooms couldn&apos;t load. Refresh the page to try again.</div>;
  if (!s || (!s.rooms.length && !s.unassigned)) return null;
  const word = s.unit === "positions" ? "filled" : "confirmed";
  return (
    <section className="box sec" data-testid="rooms" aria-labelledby="rooms-h">
      <div className="bh"><h2 id="rooms-h">Rooms</h2>{s.unassigned > 0 && <span className="small mut" data-testid="rooms-unassigned">{s.unassigned} crew without a room</span>}</div>
      {!s.rooms.length ? <p className="small mut" data-testid="rooms-none">No rooms set on crew positions yet. Add a room when you create or edit a position.</p> : (
        <div className="list">{s.rooms.map((r) => (
          <details key={r.name} className="hrow" data-testid="room" data-ready={r.ready} style={{ display: "block" }}>
            <summary style={{ cursor: "pointer", display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <b>{r.name}</b>
              <span className="small"><span className={`chip ${r.ready ? "green" : "amber"}`}>Crew {word} {r.have}/{r.need}</span> <span className="mut">{r.dates.map(fmtDate).join(", ")}</span></span>
            </summary>
            <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18 }}>{r.positions.map((p) => (
              <li key={p.id}>{p.position} · {fmtDate(p.date)} · call {fmtTime(p.call)} · {p.have}/{p.need} {word}</li>))}</ul>
            {r.callLocations.length > 0 && <p className="small mut" style={{ margin: "4px 0 0" }}>Crew report to: {r.callLocations.join(", ")}</p>}
          </details>))}</div>)}
    </section>
  );
}
