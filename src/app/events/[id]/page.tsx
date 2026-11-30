import { notFound } from "next/navigation";
import Shell, { fmtDate, fmtTime, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { addPosition, approveQuote, routeStaffing, sendOffer, uploadFile } from "./actions";

type Req = { id: string; position: string; work_date: string; call_time: string; hours: number; headcount: number; status: string; labor_org: string | null };
type Offer = { id: string; request_id: string; freelancer_id: string; status: string; offer_pay: { pay_rate: number } | null };
type RosterRow = { offer_id: string; position: string; work_date: string; call_time: string; hours: number; crew_name: string; status: string };

export default async function EventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireUser();
  const sb = s.supabase;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: ev } = await sb.from("events")
    .select("id, name, venue, city, start_date, end_date, status, labor_org, planner:planner_org(name), production:production_org(name), labor:labor_org(name)")
    .eq("id", id).maybeSingle();
  if (!ev) notFound();
  const { data: role } = await sb.rpc("event_role", { p_event: id });

  const [quotes, reqs, offers, roster, files, labor, crew, activity] = await Promise.all([
    sb.from("quotes").select("id, title, amount, status, approved_at").eq("event_id", id).order("created_at"),
    sb.from("staffing_requests").select("id, position, work_date, call_time, hours, headcount, status, labor_org").eq("event_id", id).order("work_date").order("call_time"),
    sb.from("offers").select("id, request_id, freelancer_id, status, offer_pay(pay_rate)").eq("event_id", id),
    sb.rpc("event_roster", { p_event: id }),
    sb.from("event_files").select("id, name, storage_path, created_at").eq("event_id", id).order("created_at", { ascending: false }),
    role === "production" ? sb.rpc("labor_companies") : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    role === "labor" && ev.labor_org
      ? sb.from("labor_roster").select("user_id").eq("labor_org", ev.labor_org)
      : Promise.resolve({ data: [] as { user_id: string }[] }),
    sb.from("activity").select("id, action, detail, created_at").eq("event_id", id).order("created_at", { ascending: false }).limit(12),
  ]);
  const crewIds = (crew.data ?? []).map((c) => c.user_id);
  const { data: crewProfiles } = crewIds.length
    ? await sb.from("profiles").select("id, full_name").in("id", crewIds).order("full_name")
    : { data: [] as { id: string; full_name: string }[] };
  const names = new Map((crewProfiles ?? []).map((p) => [p.id, p.full_name]));
  const signed = await Promise.all((files.data ?? []).map(async (f) => {
    const { data } = await sb.storage.from("event-files").createSignedUrl(f.storage_path, 120);
    return { ...f, url: data?.signedUrl };
  }));
  const approved = (quotes.data ?? []).some((q) => q.status === "approved");
  const offerList = (offers.data ?? []) as unknown as Offer[];
  const e = ev as unknown as { name: string; venue: string; city: string; start_date: string; end_date: string; status: string; planner: { name: string } | null; production: { name: string } | null; labor: { name: string } | null };

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/">
      <Flash msg={sp.msg} err={sp.err} />
      <div className="row">
        <h1 data-testid="event-name">{e.name}</h1>
        <span className={`status s-${e.status}`} data-testid="event-status">{e.status}</span>
      </div>
      <p className="muted">{fmtDate(e.start_date)}{e.end_date !== e.start_date ? ` to ${fmtDate(e.end_date)}` : ""} · {[e.venue, e.city].filter(Boolean).join(", ")}</p>
      <p className="tiny">Planner: {e.planner?.name} · Production: {e.production?.name} · Labor: {e.labor?.name ?? "not routed yet"} · <b>Your role: {role}</b></p>

      {(role === "planner" || role === "production") && (
        <section className="card">
          <h2>Quote</h2>
          {(quotes.data ?? []).map((q) => (
            <div key={q.id} className="row line" data-testid="quote">
              <span>{q.title}</span><b>{money(q.amount)}</b>
              <span className={`status s-${q.status}`} data-testid="quote-status">{q.status}</span>
              {role === "planner" && q.status === "sent" && (
                <form action={approveQuote}><input type="hidden" name="event" value={id} /><input type="hidden" name="quote" value={q.id} />
                  <button className="btn primary" data-testid="approve-quote">Approve quote</button></form>
              )}
            </div>
          ))}
          <p className="tiny muted">Approving records your decision only. No payment is taken in the pilot.</p>
        </section>
      )}

      {role !== "freelancer" && (
        <section className="card">
          <h2>Staffing</h2>
          {(reqs.data as Req[] ?? []).length === 0 && <p className="muted">No positions yet.</p>}
          {((reqs.data ?? []) as Req[]).map((r) => {
            const ro = offerList.filter((o) => o.request_id === r.id);
            return (
              <div key={r.id} className="req" data-testid="staffing-row">
                <div className="row">
                  <b>{r.position}</b><span className="muted">{fmtDate(r.work_date)} · call {fmtTime(r.call_time)} · {r.hours} h · need {r.headcount}</span>
                  <span className={`status s-${r.status}`} data-testid="staffing-status">{r.status}</span>
                </div>
                {role === "production" && r.status === "draft" && (
                  <form action={routeStaffing} className="inline">
                    <input type="hidden" name="event" value={id} /><input type="hidden" name="request" value={r.id} />
                    <select name="labor" required data-testid="labor-select">
                      {((labor.data ?? []) as { id: string; name: string }[]).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                    <button className="btn primary" disabled={!approved} data-testid="route-staffing">Route to labor company</button>
                    {!approved && <span className="tiny muted">Waiting for the planner to approve the quote.</span>}
                  </form>
                )}
                {role === "labor" && ro.length > 0 && (
                  <ul className="offers">{ro.map((o) => (
                    <li key={o.id} data-testid="offer-row">{names.get(o.freelancer_id) ?? "Crew member"} · {money(o.offer_pay?.pay_rate ?? 0)}/h · <span className={`status s-${o.status}`}>{o.status}</span></li>
                  ))}</ul>
                )}
                {role === "labor" && r.status === "routed" && (
                  <form action={sendOffer} className="inline">
                    <input type="hidden" name="event" value={id} /><input type="hidden" name="request" value={r.id} />
                    <select name="freelancer" required data-testid="freelancer-select">
                      {(crewProfiles ?? []).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                    </select>
                    <label className="inline">Pay $/h<input name="pay" type="number" min="1" step="0.5" required className="short" data-testid="pay-input" /></label>
                    <button className="btn primary" data-testid="send-offer">Send booking offer</button>
                  </form>
                )}
              </div>
            );
          })}
          {role === "production" && (
            <form action={addPosition} className="inline add">
              <input type="hidden" name="event" value={id} />
              <input name="position" placeholder="Position, e.g. A1 audio" required />
              <input name="date" type="date" required min={e.start_date} max={e.end_date} defaultValue={e.start_date} />
              <input name="call" type="time" required defaultValue="07:00" />
              <input name="hours" type="number" min="1" max="24" defaultValue="10" className="short" title="Hours" />
              <input name="headcount" type="number" min="1" max="50" defaultValue="1" className="short" title="Headcount" />
              <button className="btn">Add position</button>
            </form>
          )}
        </section>
      )}

      <section className="card">
        <h2>Show roster</h2>
        {roster.error ? <p className="alert">{roster.error.message}</p> : (roster.data as RosterRow[] ?? []).length === 0 ? <p className="muted">No crew confirmed yet.</p> : (
          <table data-testid="roster"><thead><tr><th>Date</th><th>Call</th><th>Position</th><th>Crew</th><th>Status</th></tr></thead>
            <tbody>{(roster.data as RosterRow[]).map((r) => (
              <tr key={r.offer_id} data-testid="roster-row"><td>{fmtDate(r.work_date)}</td><td>{fmtTime(r.call_time)}</td><td>{r.position}</td><td>{r.crew_name}</td><td><span className={`status s-${r.status}`}>{r.status}</span></td></tr>
            ))}</tbody></table>
        )}
      </section>

      <section className="card">
        <h2>Files</h2>
        {signed.length === 0 ? <p className="muted">No files yet.</p> : (
          <ul className="files">{signed.map((f) => <li key={f.id} data-testid="file-row">{f.url ? <a href={f.url} target="_blank" rel="noreferrer">{f.name}</a> : f.name}</li>)}</ul>
        )}
        {role !== "freelancer" && (
          <form action={uploadFile} className="inline">
            <input type="hidden" name="event" value={id} />
            <input type="file" name="file" required /><button className="btn">Upload</button>
            <span className="tiny muted">Up to 4 MB. Only people on this show can open files.</span>
          </form>
        )}
      </section>

      <section className="card">
        <h2>Activity</h2>
        <ul className="act">{(activity.data ?? []).map((a) => <li key={a.id}><span className="tiny muted">{new Date(a.created_at).toLocaleString("en-US")}</span> {a.action.replace(/_/g, " ")}: {a.detail}</li>)}</ul>
      </section>
    </Shell>
  );
}
