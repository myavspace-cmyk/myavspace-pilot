import Link from "next/link";
import { fmtDate, fmtTime, money } from "./Shell";
import { deskRows, deskTotals, hoursToReview, type DeskHours, type DeskOffer, type DeskReq } from "@/lib/labor-home";
import type { SupabaseClient } from "@supabase/supabase-js";
import "./phome.css";

// Crew desk: home for labor-provider office staff and a production company's Labor department. It shows the requests
// routed to this labor org, crew answers, hours to review, gig applicants and crew invoices. Same tables and row-level
// security as the show pages, Crew Roster, Gigs and Billing; no new data. Company theme colors (phome.css, `.ph`).
type Act = { kind: string; title: string; event_name: string; link: string; due: string | null };
type Gig = { id: string; event_id: string; rate: number; status: string; gig_applications: { status: string }[] | null;
  staffing_requests: { position: string; work_date: string } | null; events: { name: string } | null };
type CInv = { id: string; number: string; total: number; status: string; created_at: string };

function LoadError({ what }: { what: string }) {
  return <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load {what}. Refresh the page to try again.</div>;
}

export default async function CrewDeskHome({ sb, laborOrg, orgName, kind, todo, todoError, today, todayFallback }: {
  sb: SupabaseClient; laborOrg: string; orgName: string; kind: "labor" | "department"; todo: Act[]; todoError: boolean;
  today: string; todayFallback: boolean }) {
  const [reqQ, hoursQ, gigQ, invQ, rosterQ] = await Promise.all([
    sb.from("staffing_requests").select("id, event_id, position, work_date, call_time, headcount, status, labor_org, events(name, venue, city)")
      .eq("labor_org", laborOrg).in("status", ["routed", "filled"]).gte("work_date", today).order("work_date").order("call_time"),
    sb.from("worked_hours").select("offer_id, event_id, hours, status, submitted_at, offers(staffing_requests(labor_org, position, work_date)), events(name)").eq("status", "submitted"),
    sb.from("gigs").select("id, event_id, rate, status, gig_applications(status), staffing_requests(position, work_date), events(name)").eq("labor_org", laborOrg).eq("status", "open"),
    sb.from("crew_invoices").select("id, number, total, status, created_at").eq("labor_org", laborOrg).eq("status", "sent").order("created_at"),
    sb.from("labor_roster").select("user_id", { count: "exact", head: true }).eq("labor_org", laborOrg),
  ]);
  const reqs = (reqQ.data ?? []) as unknown as DeskReq[];
  const ids = reqs.map((r) => r.id);
  const offQ = ids.length ? await sb.from("offers").select("request_id, status").in("request_id", ids) : { data: [], error: null };
  const staffErr = !!(reqQ.error || offQ.error);
  const rows = staffErr ? [] : deskRows(reqs, (offQ.data ?? []) as DeskOffer[], laborOrg, today);
  const t = deskTotals(rows);
  const hours = hoursToReview((hoursQ.data ?? []) as unknown as DeskHours[], laborOrg);
  const gigs = ((gigQ.data ?? []) as unknown as Gig[]).map((g) => ({ ...g, applied: (g.gig_applications ?? []).filter((a) => a.status === "applied").length }));
  const applicants = gigs.reduce((n, g) => n + g.applied, 0);
  const invs = (invQ.data ?? []) as CInv[];
  const tile = (label: string, value: string | number, href: string, hot: boolean, testid: string) => (
    <Link href={href} className={`ph-tile${hot ? " hot" : ""}`} data-testid={testid}><span>{label}</span><b>{value}</b></Link>);
  const roster = kind === "labor" ? "Crew Roster" : "Staff Roster";

  return (
    <div className="ph" data-testid="crew-desk">
      {todayFallback && <div className="flash small" role="status" data-testid="clock-fallback">Couldn&apos;t read the platform date; &quot;today&quot; uses the default platform time zone (Chicago).</div>}
      <div className="ph-glance" data-testid="desk-glance">
        {tile("Action required", todoError ? "—" : todo.length, "/notifications", !todoError && todo.length > 0, "tile-actions")}
        {tile("Seats to fill", staffErr ? "—" : t.openSeats, "#desk-requests", !staffErr && t.openSeats > 0, "tile-open")}
        {tile("Waiting on crew", staffErr ? "—" : t.waiting, "#desk-requests", false, "tile-waiting")}
        {tile("Hours to review", hoursQ.error ? "—" : hours.length, "#desk-hours", !hoursQ.error && hours.length > 0, "tile-hours")}
        {tile("Gig applicants", gigQ.error ? "—" : applicants, "#desk-gigs", !gigQ.error && applicants > 0, "tile-gigs")}
        {tile("Crew invoices to pay", invQ.error ? "—" : invs.length, "/billing", !invQ.error && invs.length > 0, "tile-invoices")}
        {tile(kind === "labor" ? "Crew on roster" : "Crew on list", rosterQ.error ? "—" : rosterQ.count ?? 0, "/crew", false, "tile-roster")}
      </div>

      <div className="ph-cols">
        <div className="ph-main">
          <section className="box" id="desk-requests" data-testid="desk-requests" aria-labelledby="desk-req-h">
            <div className="bh"><h2 id="desk-req-h">Requests to staff</h2><span className="small mut">Routed to {orgName}</span><Link className="ph-more" href="/schedule">Crew Schedule</Link></div>
            {staffErr ? <LoadError what="staffing requests" /> : rows.length === 0 ? <div className="empty">No upcoming requests routed to you.</div> : (
              <div className="list">{rows.slice(0, 12).map((r) => (
                <Link key={r.id} href={`/events/${r.event_id}`} className="hrow" data-testid="desk-row">
                  <span><b>{r.position}</b><div className="small mut">{r.events?.name ?? "Show"} · {fmtDate(r.work_date)} · call {fmtTime(r.call_time)}{r.events?.venue ? ` · ${r.events.venue}` : ""}</div></span>
                  <span className="ph-acts">
                    <span className="small" data-testid="desk-count">{r.confirmed} of {r.headcount} confirmed</span>
                    {r.waiting > 0 && <span className="chip amber">{r.waiting} waiting</span>}
                    {r.declined > 0 && r.open > 0 && <span className="chip red">{r.declined} declined</span>}
                    {r.open > 0 ? <span className="chip blue" data-testid="desk-open">{r.open} to fill</span>
                      : r.confirmed >= r.headcount ? <span className="chip green">Covered</span> : <span className="chip" data-testid="desk-offers-out">All seats offered</span>}
                  </span>
                </Link>))}
                {rows.length > 12 && <div className="small mut">And {rows.length - 12} more on the <Link href="/schedule">Crew Schedule</Link>.</div>}
              </div>)}
          </section>

          <section className="box sec" id="desk-hours" data-testid="desk-hours" aria-labelledby="desk-h-h">
            <div className="bh"><h2 id="desk-h-h">Hours to review</h2></div>
            {hoursQ.error ? <LoadError what="submitted hours" /> : hours.length === 0 ? <div className="empty">No hours waiting for review.</div> : (
              <div className="list">{hours.slice(0, 8).map((h) => (
                <Link key={h.offer_id} href={`/events/${h.event_id}`} className="hrow" data-testid="desk-hour">
                  <span><b>{h.offers?.staffing_requests?.position ?? "Crew"}</b><div className="small mut">{h.events?.name ?? "Show"} · {h.offers?.staffing_requests ? fmtDate(h.offers.staffing_requests.work_date) : ""}</div></span>
                  <span className="ph-acts"><b>{h.hours ?? "—"} h</b><span className="chip amber">Submitted</span></span>
                </Link>))}</div>)}
          </section>

          <section className="box sec" id="desk-gigs" data-testid="desk-gigs" aria-labelledby="desk-g-h">
            <div className="bh"><h2 id="desk-g-h">Open gigs</h2>{kind === "labor" && <Link className="ph-more" href="/gigs">Gigs</Link>}</div>
            {gigQ.error ? <LoadError what="open gigs" /> : gigs.length === 0 ? <div className="empty">No open gigs posted.</div> : (
              <div className="list">{gigs.map((g) => (
                <Link key={g.id} href={`/events/${g.event_id}`} className="hrow" data-testid="desk-gig">
                  <span><b>{g.staffing_requests?.position ?? "Gig"}</b><div className="small mut">{g.events?.name ?? "Show"}{g.staffing_requests ? ` · ${fmtDate(g.staffing_requests.work_date)}` : ""} · {money(g.rate)}/h</div></span>
                  <span className="ph-acts">{g.applied > 0 ? <span className="chip blue">{g.applied} applied</span> : <span className="chip">No applicants yet</span>}</span>
                </Link>))}</div>)}
          </section>
        </div>

        <aside className="ph-side">
          <section className="box" data-testid="desk-actions" aria-labelledby="desk-a-h">
            <div className="bh"><h2 id="desk-a-h">Action required</h2>{todo.length > 5 && <Link className="ph-more" href="/notifications">All {todo.length}</Link>}</div>
            {todoError ? <LoadError what="your to-do list" /> : todo.length === 0 ? <div className="empty">Nothing waiting on you.</div> : (
              <div className="list">{todo.slice(0, 5).map((a, i) => (
                <Link key={i} href={a.link} className="hrow" data-testid="home-action"><span><b>{a.title}</b><div className="small mut">{a.event_name}{a.due ? ` · ${a.due < today ? "overdue" : fmtDate(a.due)}` : ""}</div></span></Link>))}</div>)}
          </section>
          <section className="box sec" data-testid="desk-invoices" aria-labelledby="desk-i-h">
            <div className="bh"><h2 id="desk-i-h">Crew invoices</h2><Link className="ph-more" href="/billing">Billing</Link></div>
            {invQ.error ? <LoadError what="crew invoices" /> : invs.length === 0 ? <div className="empty">No crew invoices waiting.</div> : (
              <div className="list">{invs.slice(0, 5).map((i) => (
                <Link key={i.id} href="/billing" className="hrow" data-testid="desk-invoice"><span><b>{i.number}</b><div className="small mut">Received {fmtDate(i.created_at.slice(0, 10))}</div></span><span className="ph-acts"><b>{money(i.total)}</b></span></Link>))}</div>)}
          </section>
          <section className="box sec" aria-labelledby="desk-t-h">
            <div className="bh"><h2 id="desk-t-h">{orgName}</h2></div>
            <nav className="ph-tools" aria-label="Crew tools" data-testid="desk-tools">
              <Link href="/crew">{roster}</Link><Link href="/schedule">Crew Schedule</Link>{kind === "labor" && <Link href="/gigs">Gigs</Link>}
              <Link href="/billing">Billing</Link><Link href="/find">Find freelancers</Link><Link href="/history">History</Link>
            </nav>
          </section>
        </aside>
      </div>
    </div>
  );
}
