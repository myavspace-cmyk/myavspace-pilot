import Link from "next/link";
import Shell, { fmtDate, fmtTime, money } from "@/app/Shell";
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
    <div className="month card">
      <b>{first.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</b>
      <div className="mgrid">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <span key={i} className="dow">{d}</span>)}
        {cells.map((d, i) => <span key={i} className={d && marks.get(d) ? `day m-${marks.get(d)}` : "day"}>{d ?? ""}</span>)}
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
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/calendar">
      <Flash msg={sp.msg} err={sp.err} />
      <h1>My calendar</h1>
      <div className="months">{[...months.entries()].map(([k, m]) => <Month key={k} year={+k.slice(0, 4)} month={+k.slice(5, 7) - 1} marks={m} />)}</div>
      {rows.length === 0 ? <p className="muted card">No bookings or offers yet.</p> : (
        <div className="stack">{rows.map((r) => {
          const q = r.staffing_requests!;
          return (
            <div key={r.id} className={`card cal st-${r.status}`} data-testid="calendar-item">
              <div className="row">
                <b>{fmtDate(q.work_date)} · call {fmtTime(q.call_time)}</b>
                <span className={`status s-${r.status}`} data-testid="calendar-status">{r.status === "sent" ? "offer" : r.status}</span>
              </div>
              <div>{q.position} · {q.hours} h · {r.events ? <Link href={`/events/${r.event_id}`}>{r.events.name}</Link> : "Show no longer shared"}</div>
              {r.events && <div className="muted">{[r.events.venue, r.events.city].filter(Boolean).join(", ")}</div>}
              <div>Your rate: <b>{money(r.offer_pay?.pay_rate ?? 0)}/h</b></div>
              {r.status === "sent" && (
                <div className="inline">
                  <form action={respondOffer}><input type="hidden" name="offer" value={r.id} /><input type="hidden" name="accept" value="1" /><button className="btn primary" data-testid="confirm-offer">Confirm booking</button></form>
                  <form action={respondOffer}><input type="hidden" name="offer" value={r.id} /><input type="hidden" name="accept" value="0" /><button className="btn">Decline</button></form>
                </div>
              )}
            </div>
          );
        })}</div>
      )}
    </Shell>
  );
}
