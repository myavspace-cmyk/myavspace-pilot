import Link from "next/link";
import { notFound } from "next/navigation";
import Shell, { Chip, fmtDate, fmtTime, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { addPosition, approveQuote, routeStaffing, sendOffer, uploadFile } from "./actions";

type Req = { id: string; position: string; work_date: string; call_time: string; hours: number; headcount: number; status: string; labor_org: string | null };
type Offer = { id: string; request_id: string; freelancer_id: string; status: string; offer_pay: { pay_rate: number } | null };
const ROLE: Record<string, string> = { planner: "Event planner", production: "Production", labor: "Labor provider", freelancer: "Booked crew" };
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

  const [quotes, reqs, offers, roster, contacts, files, labor, crew, activity] = await Promise.all([
    sb.from("quotes").select("id, title, amount, status, approved_at").eq("event_id", id).order("created_at"),
    sb.from("staffing_requests").select("id, position, work_date, call_time, hours, headcount, status, labor_org").eq("event_id", id).order("work_date").order("call_time"),
    sb.from("offers").select("id, request_id, freelancer_id, status, offer_pay(pay_rate)").eq("event_id", id),
    sb.rpc("event_roster", { p_event: id }),
    role === "production" || role === "labor" ? sb.rpc("event_crew_contacts", { p_event: id }) : Promise.resolve({ data: [] as { offer_id: string; phone: string | null }[] }),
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
  const phones = new Map(((contacts.data ?? []) as { offer_id: string; phone: string | null }[]).map((c) => [c.offer_id, c.phone]));
  const showPhones = role === "production" || role === "labor";
  const approved = (quotes.data ?? []).some((q) => q.status === "approved");
  const offerList = (offers.data ?? []) as unknown as Offer[];
  const e = ev as unknown as { name: string; venue: string; city: string; start_date: string; end_date: string; status: string; planner: { name: string } | null; production: { name: string } | null; labor: { name: string } | null };

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/" title={e.name}>
      <div className="head">
        <div>
          <Link href="/" className="small mut">← Shows</Link>
          <h1 data-testid="event-name" style={{ marginTop: 6 }}>{e.name}</h1>
          <p className="sub">{fmtDate(e.start_date)}{e.end_date !== e.start_date ? ` – ${fmtDate(e.end_date)}` : ""} · {[e.venue, e.city].filter(Boolean).join(", ")}</p>
        </div>
        <div className="acts"><Chip s={e.status} testid="event-status" /><span className="chip blue">You: {ROLE[role ?? ""] ?? role}</span></div>
      </div>
      <Flash msg={sp.msg} err={sp.err} />

      <div className="grid g2">
        <div className="grid" style={{ alignContent: "start" }}>
          {(role === "planner" || role === "production") && (
            <section className="box">
              <div className="bh"><h2>Quote</h2></div>
              {(quotes.data ?? []).map((q) => (
                <div key={q.id} className="app-row" data-testid="quote">
                  <span className="chip">Quote</span>
                  <div><b>{q.title}</b><div className="small mut">{money(q.amount)}</div></div>
                  <div className="row">
                    <Chip s={q.status} testid="quote-status" />
                    {role === "planner" && q.status === "sent" && (
                      <form action={approveQuote}><input type="hidden" name="event" value={id} /><input type="hidden" name="quote" value={q.id} />
                        <button className="btn pri sm" data-testid="approve-quote">Approve quote</button></form>
                    )}
                  </div>
                </div>
              ))}
              <p className="note" style={{ marginTop: 10 }}>Approving records your decision only. No payment is taken in the pilot.</p>
            </section>
          )}

          {role !== "freelancer" && (
            <section className="box">
              <div className="bh"><h2>Staffing</h2>{e.labor && <span className="chip blue" style={{ marginLeft: "auto" }}>{e.labor.name}</span>}</div>
              {((reqs.data ?? []) as Req[]).length === 0 && <div className="empty">No positions yet.</div>}
              {((reqs.data ?? []) as Req[]).map((r) => {
                const ro = offerList.filter((o) => o.request_id === r.id);
                return (
                  <div key={r.id} className="req" data-testid="staffing-row">
                    <div className="row">
                      <b>{r.position}</b>
                      <span className="small mut">{fmtDate(r.work_date)} · call {fmtTime(r.call_time)} · {r.hours} h · need {r.headcount}</span>
                      <span style={{ marginLeft: "auto" }}><Chip s={r.status} testid="staffing-status" /></span>
                    </div>
                    {role === "production" && r.status === "draft" && (
                      <form action={routeStaffing} className="inl">
                        <input type="hidden" name="event" value={id} /><input type="hidden" name="request" value={r.id} />
                        <label className="f">Labor company
                          <select name="labor" required data-testid="labor-select">
                            {((labor.data ?? []) as { id: string; name: string }[]).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                          </select></label>
                        <button className="btn pri" disabled={!approved} data-testid="route-staffing">Route to labor</button>
                        {!approved && <span className="small mut">Waiting for the planner to approve the quote.</span>}
                      </form>
                    )}
                    {role === "labor" && ro.length > 0 && (
                      <div className="list" style={{ marginTop: 6 }}>{ro.map((o) => (
                        <div key={o.id} className="hrow" data-testid="offer-row"><span>{names.get(o.freelancer_id) ?? "Crew member"}</span><span className="row"><b>{money(o.offer_pay?.pay_rate ?? 0)}/h</b><Chip s={o.status} /></span></div>
                      ))}</div>
                    )}
                    {role === "labor" && r.status === "routed" && (
                      <form action={sendOffer} className="inl">
                        <input type="hidden" name="event" value={id} /><input type="hidden" name="request" value={r.id} />
                        <label className="f">Crew member
                          <select name="freelancer" required data-testid="freelancer-select">
                            {(crewProfiles ?? []).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                          </select></label>
                        <label className="f short">Pay $/h<input name="pay" type="number" min="1" step="0.5" required data-testid="pay-input" /></label>
                        <button className="btn pri" data-testid="send-offer">Send booking offer</button>
                      </form>
                    )}
                  </div>
                );
              })}
              {role === "production" && (
                <form action={addPosition} className="inl" style={{ borderTop: "1px dashed var(--line)", paddingTop: 12, marginTop: 12 }}>
                  <input type="hidden" name="event" value={id} />
                  <label className="f">Position<input name="position" placeholder="e.g. A1 Audio" required /></label>
                  <label className="f">Date<input name="date" type="date" required min={e.start_date} max={e.end_date} defaultValue={e.start_date} /></label>
                  <label className="f short">Call<input name="call" type="time" required defaultValue="07:00" /></label>
                  <label className="f short">Hours<input name="hours" type="number" min="1" max="24" defaultValue="10" /></label>
                  <label className="f short">Need<input name="headcount" type="number" min="1" max="50" defaultValue="1" /></label>
                  <button className="btn">Add position</button>
                </form>
              )}
            </section>
          )}

          <section className="box">
            <div className="bh"><h2>Show roster</h2></div>
            {roster.error ? <p className="flash err">{roster.error.message}</p> : ((roster.data ?? []) as RosterRow[]).length === 0 ? <div className="empty">No crew confirmed yet.</div> : (
              <table className="stack" data-testid="roster"><thead><tr><th>Date</th><th>Call</th><th>Position</th><th>Crew</th>{showPhones && <th>Phone</th>}<th>Status</th></tr></thead>
                <tbody>{((roster.data ?? []) as RosterRow[]).map((r) => (
                  <tr key={r.offer_id} data-testid="roster-row"><td data-l="Date">{fmtDate(r.work_date)}</td><td data-l="Call">{fmtTime(r.call_time)}</td><td data-l="Position">{r.position}</td><td data-l="Crew"><b>{r.crew_name}</b></td>{showPhones && <td data-l="Phone" data-testid="roster-phone">{phones.get(r.offer_id) ? <a href={`tel:${phones.get(r.offer_id)}`}>{phones.get(r.offer_id)}</a> : <span className="mut">—</span>}</td>}<td data-l="Status"><Chip s={r.status} /></td></tr>
                ))}</tbody></table>
            )}
          </section>
        </div>

        <div className="grid" style={{ alignContent: "start" }}>
          <section className="box">
            <div className="bh"><h2>Show details</h2></div>
            <div className="kv">
              <span className="mut">Planner</span><span>{e.planner?.name}</span>
              <span className="mut">Production</span><span>{e.production?.name}</span>
              <span className="mut">Labor</span><span>{e.labor?.name ?? "Not routed yet"}</span>
              <span className="mut">Venue</span><span>{e.venue}</span>
            </div>
          </section>
          <section className="box">
            <div className="bh"><h2>Files</h2></div>
            {signed.length === 0 ? <div className="empty">No files yet.</div> : (
              <div className="list">{signed.map((f) => <div key={f.id} className="hrow" data-testid="file-row">{f.url ? <a href={f.url} target="_blank" rel="noreferrer">{f.name}</a> : f.name}</div>)}</div>
            )}
            {role !== "freelancer" && (
              <form action={uploadFile} className="inl">
                <input type="hidden" name="event" value={id} />
                <input type="file" name="file" required className="small" /><button className="btn sm">Upload</button>
                <p className="small mut" style={{ width: "100%" }}>Up to 4 MB. Only people on this show can open files.</p>
              </form>
            )}
          </section>
          <section className="box">
            <div className="bh"><h2>Activity</h2></div>
            {(activity.data ?? []).length === 0 ? <p className="small mut">Nothing yet.</p> : (
              <div className="list">{(activity.data ?? []).map((a) => <div key={a.id} className="hrow small"><span>{a.action.replace(/_/g, " ")}: {a.detail}</span><span className="mut">{new Date(a.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span></div>)}</div>
            )}
          </section>
        </div>
      </div>
    </Shell>
  );
}
