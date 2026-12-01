import Link from "next/link";
import Shell, { Chip, fmtDate, fmtTime, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { respondOffer } from "./actions";

type Row = { id: string; status: string; event_id: string; offer_pay: { pay_rate: number } | null;
  staffing_requests: { position: string; work_date: string; call_time: string; hours: number } | null;
  events: { name: string; venue: string; city: string } | null };

function Month({ year, month, marks }: { year: number; month: number; marks: Map<number, string> }) {
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first.getDay()).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  return (
    <div className="box">
      <b>{first.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</b>
      <div className="mcal">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <span key={i} className="dow">{d}</span>)}
        {cells.map((d, i) => <span key={i} className={`d ${d ? marks.get(d) ?? "" : ""}`}>{d ?? ""}</span>)}
      </div>
    </div>
  );
}

export default async function Calendar({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data } = await s.supabase.from("offers")
    .select("id, status, event_id, offer_pay(pay_rate), staffing_requests(position, work_date, call_time, hours), events(name, venue, city)")
    .eq("freelancer_id", s.user.id);
  const rows = ((data ?? []) as unknown as Row[]).filter((r) => r.staffing_requests)
    .sort((a, b) => (a.staffing_requests!.work_date + a.staffing_requests!.call_time).localeCompare(b.staffing_requests!.work_date + b.staffing_requests!.call_time));
  const months = new Map<string, Map<number, string>>();
  rows.filter((r) => r.status !== "declined").forEach((r) => {
    const d = r.staffing_requests!.work_date; const key = d.slice(0, 7);
    if (!months.has(key)) months.set(key, new Map());
    const m = months.get(key)!; const day = Number(d.slice(8, 10));
    if (m.get(day) !== "confirmed") m.set(day, r.status);
  });
  const upcoming = rows.filter((r) => r.status === "confirmed").length;
  const waiting = rows.filter((r) => r.status === "sent").length;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/calendar" title="My calendar">
      <div className="head"><div><h1>My calendar</h1><p className="sub">{upcoming} confirmed · {waiting} waiting for your answer</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <div className="grid g2">
        <div className="grid" style={{ alignContent: "start" }}>
          {rows.length === 0 ? <div className="empty">No bookings or offers yet.</div> : rows.map((r) => {
            const q = r.staffing_requests!;
            return (
              <div key={r.id} className={`box calrow ${r.status}`} data-testid="calendar-item">
                <div className="row">
                  <b>{fmtDate(q.work_date)} · call {fmtTime(q.call_time)}</b>
                  <span style={{ marginLeft: "auto" }}><Chip s={r.status} label={r.status === "sent" ? "offer" : r.status} testid="calendar-status" /></span>
                </div>
                <div style={{ marginTop: 4 }}>{q.position} · {q.hours} h · {r.events ? <Link href={`/events/${r.event_id}`}>{r.events.name}</Link> : "Show no longer shared"}</div>
                {r.events && <div className="small mut">{[r.events.venue, r.events.city].filter(Boolean).join(", ")}</div>}
                <div className="small" style={{ marginTop: 4 }}>Your rate: <b>{money(r.offer_pay?.pay_rate ?? 0)}/h</b></div>
                {r.status === "sent" && (
                  <div className="row" style={{ marginTop: 10 }}>
                    <form action={respondOffer}><input type="hidden" name="offer" value={r.id} /><input type="hidden" name="accept" value="1" /><button className="btn ok sm" data-testid="confirm-offer">Confirm booking</button></form>
                    <form action={respondOffer}><input type="hidden" name="offer" value={r.id} /><input type="hidden" name="accept" value="0" /><button className="btn sm">Decline</button></form>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="grid" style={{ alignContent: "start" }}>
          {[...months.entries()].map(([k, m]) => <Month key={k} year={+k.slice(0, 4)} month={+k.slice(5, 7) - 1} marks={m} />)}
          <div className="legend"><span><span className="chip green">Confirmed</span></span><span><span className="chip amber">Offer</span></span></div>
        </div>
      </div>
    </Shell>
  );
}
