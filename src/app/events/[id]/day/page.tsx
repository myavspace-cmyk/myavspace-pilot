import { companyStaff } from "@/lib/company-scope";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Shell, { Chip, fmtDate, fmtTime } from "@/app/Shell";
import { requireUser } from "@/lib/session";
import RunOfShow from "../RunOfShow";
import FloorPlans from "../FloorPlans";

// Show Day: crew, check-in, open spots, gear and rentals for one day of a show, on one page.
// For production office staff and labor coordinators (outside labor companies see only their own crew).
type Roster = { offer_id: string; position: string; work_date: string; call_time: string; hours: number; crew_name: string; status: string; team_org: string | null; team: string | null };
type Scope = { work_date: string; scope_org: string; scope_name: string; scope_kind: string; lead_user: string | null; lead_name: string | null; crew: number };
type Att = { offer_id: string; time_in: string | null; time_out: string | null };
type Req = { id: string; position: string; work_date: string; call_time: string; headcount: number; status: string; labor_org: string | null };
type Line = { section_id: string; qty: number; status: string };
type Sec = { id: string; label: string; position: number };
type Rental = { id: string; title: string; start_date: string; end_date: string; status: string; rental_offers: { status: string; orgs: { name: string } | null }[] };

const GEAR = ["planned", "pulled", "packed", "loaded", "returned", "damaged"];
const GEAR_LABEL: Record<string, string> = { planned: "planned", pulled: "pulled", packed: "packed", loaded: "loaded", returned: "returned", damaged: "damaged" };
const addDays = (d: string, n: number) => { const x = new Date(d + "T12:00:00"); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const dayLabel = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export default async function ShowDay({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await requireUser();
  const sb = s.supabase;
  const [{ data: ev }, { data: role }, { data: today }] = await Promise.all([
    sb.from("events").select("id, name, venue, city, start_date, end_date, production_org").eq("id", id).maybeSingle(),
    sb.rpc("event_role", { p_event: id }),
    sb.rpc("pilot_today"),
  ]);
  if (!ev) notFound();
  if (role !== "production" && role !== "labor") redirect(`/events/${id}`);
  const { data: tech } = role === "production" ? await sb.rpc("is_inhouse_tech", { p_org: ev.production_org }) : { data: false };
  if (tech) redirect(`/events/${id}`);
  const { data: seesGear } = role === "production" ? await sb.rpc("sees_gear", { p_org: ev.production_org }) : { data: false };

  const [roster, reqs, scopes, gearWin, contacts, offerRows] = await Promise.all([
    sb.rpc("event_roster", { p_event: id }),
    sb.from("staffing_requests").select("id, position, work_date, call_time, headcount, status, labor_org").eq("event_id", id).order("work_date").order("call_time"),
    sb.rpc("checkin_scopes", { p_event: id }),
    seesGear ? sb.from("event_gear").select("prep_days, return_days").eq("event_id", id).maybeSingle() : Promise.resolve({ data: null }),
    sb.rpc("event_crew_contacts", { p_event: id }),
    sb.from("offers").select("request_id, status").eq("event_id", id).in("status", ["sent", "confirmed"]),
  ]);
  const crew = ((roster.data ?? []) as Roster[]).filter((r) => r.status !== "declined" && r.status !== "unavailable");
  const reqList = (reqs.data ?? []) as Req[];
  const scopeList = (scopes.data ?? []) as Scope[];
  const phones = new Map(((contacts.data ?? []) as { offer_id: string; phone: string | null }[]).map((c) => [c.offer_id, c.phone]));

  // Days to pick: every show day, every crew day, and (for warehouse) prep and return days.
  const days = new Set<string>();
  for (let d = ev.start_date; d <= (ev.end_date ?? ev.start_date); d = addDays(d, 1)) days.add(d);
  crew.forEach((c) => days.add(c.work_date)); reqList.forEach((r) => days.add(r.work_date));
  const prep = gearWin.data ? addDays(ev.start_date, -(gearWin.data.prep_days ?? 1)) : null;
  const ret = gearWin.data ? addDays(ev.end_date ?? ev.start_date, gearWin.data.return_days ?? 1) : null;
  if (prep) days.add(prep); if (ret) days.add(ret);
  const dayList = [...days].sort();
  const t = String(today ?? "");
  // Default: today or the next day ahead; for a finished show, its first show day.
  const date = sp.date && dayList.includes(sp.date) ? sp.date : dayList.find((d) => d >= t) ?? ev.start_date;

  // Check-in times for the scopes this person can see (their own company, or as a show lead).
  const myScopes = scopeList.filter((x) => x.work_date === date);
  const att = new Map<string, Att>();
  await Promise.all(myScopes.map(async (sc) => {
    const { data } = await sb.rpc("attendance_sheet", { p_event: id, p_date: date, p_scope: sc.scope_org });
    ((data ?? []) as Att[]).forEach((a) => att.set(a.offer_id, a));
  }));

  const todays = crew.filter((c) => c.work_date === date).sort((a, b) => a.call_time.localeCompare(b.call_time) || a.position.localeCompare(b.position));
  const teams = [...new Set(todays.map((c) => c.team ?? "Crew"))];
  const confirmed = todays.filter((c) => c.status === "confirmed" || c.status === "change pending");
  const inNow = confirmed.filter((c) => att.get(c.offer_id)?.time_in && !att.get(c.offer_id)?.time_out).length;
  const outNow = confirmed.filter((c) => att.get(c.offer_id)?.time_out).length;
  // Open spots: requested headcount minus people confirmed or offered for that position and call.
  const open = reqList.filter((r) => r.work_date === date && r.status !== "cancelled").map((r) => {
    const taken = ((offerRows.data ?? []) as { request_id: string }[]).filter((o) => o.request_id === r.id).length;
    return { ...r, gap: Math.max(r.headcount - taken, 0) };
  }).filter((r) => r.gap > 0);
  const openTotal = open.reduce((a, r) => a + r.gap, 0);

  let gear: React.ReactNode = null;
  if (seesGear) {
    const [{ data: secs }, { data: lines, error: linesErr }, { data: rents }] = await Promise.all([
      sb.from("gear_sections").select("id, label, position").eq("event_id", id).order("position"),
      sb.from("gear_lines").select("section_id, qty, status").eq("event_id", id),
      sb.from("rental_requests").select("id, title, start_date, end_date, status, rental_offers(status, orgs(name))").eq("event_id", id).in("status", ["booked", "done"]),
    ]);
    const ls = (lines ?? []) as Line[];
    const sum = (arr: Line[]) => GEAR.map((st) => [st, arr.filter((l) => l.status === st).reduce((a, l) => a + l.qty, 0)] as const).filter(([, n]) => n > 0);
    const rentals = ((rents ?? []) as unknown as Rental[]).map((r) => ({ ...r, booked: r.rental_offers.find((o) => ["accepted", "delivered", "returned"].includes(o.status)) })).filter((r) => r.booked);
    const isPrep = date === prep, isReturn = date === ret || date === (ev.end_date ?? ev.start_date);
    const notBack = ls.filter((l) => l.status !== "returned").reduce((a, l) => a + l.qty, 0);
    gear = (
      <section className="box sec" data-testid="day-gear">
        <div className="bh"><h2>Gear</h2><span className="small mut">{isPrep ? "Prep day" : date === ret ? "Return day" : ""}</span>
          <span className="r row small" style={{ gap: 10 }}><Link href={`/events/${id}/gear`}>Gear list</Link>{date >= (ev.end_date ?? ev.start_date) && <Link href={`/events/${id}/wrap`} data-testid="day-wrap-link">Wrap check-in</Link>}</span></div>
        {linesErr ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load the gear list. Refresh the page to try again.</div> : ls.length === 0 ? <div className="empty">No gear list yet.</div> : <>
          <p className="small" style={{ margin: 0 }} data-testid="day-gear-total">{sum(ls).map(([st, n]) => `${n} ${GEAR_LABEL[st]}`).join(" · ")}</p>
          {isReturn && notBack > 0 && <p className="small" style={{ margin: "6px 0 0", color: "var(--amber, #b45309)" }}>{notBack} units still out. Check them in on Wrap check-in.</p>}
          <table className="stack" style={{ marginTop: 8 }}><thead><tr><th>Section</th><th>Status</th></tr></thead><tbody>
            {((secs ?? []) as Sec[]).map((x) => { const sl = ls.filter((l) => l.section_id === x.id); return (
              <tr key={x.id} data-testid="day-gear-row"><td data-l="Section"><b>{x.label}</b></td>
                <td data-l="Status" className="small">{sl.length ? sum(sl).map(([st, n]) => `${n} ${GEAR_LABEL[st]}`).join(" · ") : <span className="mut">Empty</span>}</td></tr>); })}
          </tbody></table></>}
        {rentals.length > 0 && <>
          <h3 style={{ margin: "12px 0 4px", fontSize: 14 }}>Rentals</h3>
          <div className="list">{rentals.map((r) => {
            const st = r.booked!.status; const late = st === "delivered" && r.end_date < t;
            return (
              <div key={r.id} className="hrow small" data-testid="day-rental">
                <span><b>{r.booked!.orgs?.name ?? "Rental company"}</b> · {fmtDate(r.start_date)} – {fmtDate(r.end_date)}</span>
                <span>{st === "accepted" ? (r.start_date <= date ? <span className="chip amber">Due in</span> : <span className="chip">Booked</span>)
                  : st === "delivered" ? <span className={`chip ${late ? "red" : r.end_date <= date ? "amber" : "blue"}`}>{late ? "Overdue back" : r.end_date <= date ? "Due back" : "With you"}</span>
                  : <span className="chip green">Returned</span>}</span>
              </div>); })}</div></>}
      </section>);
  }

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/" title={`${ev.name}: show day`}>
      <div className="head"><div>
        <Link href={`/events/${id}`} className="small mut">← {ev.name}</Link>
        <h1 style={{ marginTop: 6 }} data-testid="day-title">Show day · {dayLabel(date)}</h1>
        <p className="sub">{[ev.venue, ev.city].filter(Boolean).join(", ")}{date === t ? " · Today" : ""}</p></div></div>
      <div className="tabs" data-testid="day-tabs" style={{ flexWrap: "wrap" }}>
        {dayList.map((d) => <Link key={d} href={`/events/${id}/day?date=${d}`} className={d === date ? "on" : ""} data-testid="day-tab">
          {dayLabel(d)}{d === prep ? " · prep" : d === ret ? " · return" : ""}</Link>)}
      </div>

      <div className="grid g2">
        <div className="grid" style={{ alignContent: "start" }}>
          <RunOfShow sb={sb} eventId={id} start={date} end={date} />
          <FloorPlans sb={sb} eventId={id} compact />
          <section className="box" data-testid="day-crew">
            <div className="bh"><h2>Crew</h2>
              <span className="small mut" data-testid="day-crew-count">{confirmed.length} confirmed{myScopes.length ? ` · ${inNow} in · ${outNow} out` : ""}</span></div>
            {roster.error ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load the crew for this day. Refresh the page to try again.</div> : todays.length === 0 ? <div className="empty">No crew booked for this day.</div> : teams.map((tm) => (
              <div key={tm} style={{ marginTop: 6 }}>
                {teams.length > 1 && <b className="small">{tm}</b>}
                <table className="stack"><thead><tr><th>Call</th><th>Position</th><th>Name</th><th>Check-in</th></tr></thead><tbody>
                  {todays.filter((c) => (c.team ?? "Crew") === tm).map((c) => { const a = att.get(c.offer_id); return (
                    <tr key={c.offer_id} data-testid="day-crew-row">
                      <td data-l="Call">{fmtTime(c.call_time)}<div className="small mut">{c.hours} h</div></td>
                      <td data-l="Position">{c.position}</td>
                      <td data-l="Name"><div>{c.crew_name}{phones.get(c.offer_id) && <div className="small"><a href={`tel:${phones.get(c.offer_id)}`} style={{ whiteSpace: "nowrap" }}>{phones.get(c.offer_id)}</a></div>}
                        {c.status !== "confirmed" && <div><Chip s={c.status === "sent" ? "sent" : c.status} label={c.status === "sent" ? "Offer sent" : c.status} /></div>}</div></td>
                      <td data-l="Check-in" className="small">{!a ? <span className="mut">–</span> : a.time_out ? `Out ${fmtTime(a.time_out)}` : a.time_in ? <span style={{ color: "var(--green, #15803d)" }}>In {fmtTime(a.time_in)}</span> : <span className="mut">Not in yet</span>}</td>
                    </tr>); })}
                </tbody></table></div>))}
            {myScopes.length > 0 && <div className="row small" style={{ gap: 10, marginTop: 8, flexWrap: "wrap" }}>
              {myScopes.map((sc) => <span key={sc.scope_org}>{sc.scope_name}: lead {sc.lead_name ?? <i>not set</i>} · <Link href={`/events/${id}/sheet?date=${date}&scope=${sc.scope_org}`} target="_blank">Sign-in sheet</Link></span>)}
              <Link href={`/events/${id}#checkin`}>Check crew in or out</Link></div>}
          </section>
          {open.length > 0 && (
            <section className="box" data-testid="day-open">
              <div className="bh"><h2>Open spots</h2><span className="chip amber">{openTotal}</span></div>
              <div className="list">{open.map((r) => <div key={r.id} className="hrow small" data-testid="day-open-row"><span>{fmtTime(r.call_time)} · {r.position}</span><span><b>{r.gap}</b> of {r.headcount} open</span></div>)}</div>
              <p className="small mut" style={{ margin: "6px 0 0" }}>Fill them from the <Link href={`/events/${id}`}>show page</Link>.</p>
            </section>)}
        </div>
        <div className="grid" style={{ alignContent: "start" }}>
          {gear}
          <section className="box" data-testid="day-links">
            <div className="bh"><h2>Shortcuts</h2></div>
            <div className="list small">
              <Link href={`/events/${id}`} className="hrow">Show page<span>→</span></Link>
              {seesGear && <Link href={`/events/${id}/gear`} className="hrow">Gear list<span>→</span></Link>}
              {seesGear && <Link href={`/events/${id}/wrap`} className="hrow">Wrap check-in<span>→</span></Link>}
              {role === "production" && <Link href={`/events/${id}/money`} className="hrow">Quotes and invoices<span>→</span></Link>}
              {role === "labor" && <Link href={`/events/${id}/bill`} className="hrow">Bill for hours<span>→</span></Link>}
              <Link href={`/events/${id}/recap`} className="hrow">Recap and notes<span>→</span></Link>
            </div>
          </section>
        </div>
      </div>
    </Shell>
  );
}
