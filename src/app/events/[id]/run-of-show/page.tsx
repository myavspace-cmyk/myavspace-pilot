import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { fmtDate } from "@/app/Shell";
import PrintButton from "../sheet/PrintButton";

// Printable run of show for one day, every room the viewer may see (feature "ros"; row-level security decides rooms).
// Each room loads completely (exact count); a short load is stated on the sheet instead of silently printing less.
type Item = { starts: string; ends: string | null; ends_next_day: boolean; start_fold: number; kind: string; title: string; owner_position: string | null; notes: string | null; position: number };
const t12 = (x: string) => { const [h, m] = x.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const KIND: Record<string, string> = { segment: "", cue: "Cue", break: "Break", doors: "Doors", rehearsal: "Rehearsal", load_in: "Load-in", strike: "Strike" };

export default async function RunOfShowSheet({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const { day } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) notFound();
  const { supabase: sb } = await requireUser();
  const on = await sb.rpc("feature_on", { p_key: "ros" });
  if (on.error || on.data !== true) notFound();
  const [evQ, roomsQ, tzQ] = await Promise.all([
    sb.from("events").select("name, venue, city").eq("id", id).maybeSingle(),
    sb.from("event_rooms").select("id, name, floor").eq("event_id", id).order("position").limit(100),
    sb.rpc("ros_event_tz", { p_event: id }),
  ]);
  const ev = evQ.data as { name: string; venue: string | null; city: string | null } | null;
  if (!ev || roomsQ.error) notFound();
  const rooms = (roomsQ.data ?? []) as { id: string; name: string; floor: string | null }[];
  const per = await Promise.all(rooms.map((r) => sb.from("ros_items").select("starts, ends, ends_next_day, start_fold, kind, title, owner_position, notes, position", { count: "exact" })
    .eq("event_id", id).eq("room_id", r.id).eq("day", day).order("position").limit(301)));
  return (
    <div className="sheet-page" style={{ maxWidth: 900, margin: "24px auto", padding: "0 16px" }}>
      <style>{`@media print{.noprint{display:none!important} body{background:#fff} .sheet-page{margin:0;max-width:none} .ros-room-sheet{break-inside:avoid}} .sheet td,.sheet th{border:1px solid #999;padding:6px;text-align:left;font-size:13px;vertical-align:top} .sheet{border-collapse:collapse;width:100%;margin:6px 0 18px}`}</style>
      <div className="noprint row" style={{ marginBottom: 16 }}><Link href={`/events/${id}#run-of-show`} className="btn ghost">← Back to show</Link><PrintButton /></div>
      <h1 style={{ marginBottom: 4 }}>Run of show</h1>
      <p data-testid="ros-sheet-head"><b>{ev.name}</b> · {fmtDate(day)} · {[ev.venue, ev.city].filter(Boolean).join(", ")}</p>
      <p className="small">Times in {(tzQ.data as string | null) ?? "the show's time zone"}</p>
      {rooms.length === 0 && <p>No rooms you can see.</p>}
      {rooms.map((r, i) => {
        const q = per[i]; const items = ((q.data ?? []) as Item[]).slice(0, 300); const short = !!q.error || (q.count ?? items.length) > items.length;
        return (
          <section key={r.id} className="ros-room-sheet" data-testid="ros-sheet-room">
            <h2 style={{ fontSize: 16, margin: "12px 0 0" }}>{r.name}{r.floor ? ` · ${r.floor}` : ""}</h2>
            {short && <p className="flash err" role="alert">Not every item for this room loaded. Don&apos;t rely on this printout; reload and print again.</p>}
            {items.length === 0 ? <p className="small">Nothing scheduled.</p> : (
              <table className="sheet"><thead><tr><th style={{ width: "22%" }}>Time</th><th>What</th><th style={{ width: "14%" }}>Who</th></tr></thead>
                <tbody>{items.map((it, k) => <tr key={k} data-testid="ros-sheet-item"><td>{t12(it.starts)}{it.start_fold ? " (2nd)" : ""}{it.ends ? `–${t12(it.ends)}${it.ends_next_day ? " (next day)" : ""}` : ""}</td>
                  <td><b>{it.title}</b>{KIND[it.kind] ? ` · ${KIND[it.kind]}` : ""}{it.notes ? <div style={{ fontSize: 12 }}>{it.notes}</div> : null}</td><td>{it.owner_position ?? ""}</td></tr>)}</tbody></table>)}
          </section>);
      })}
    </div>
  );
}
