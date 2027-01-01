import Link from "next/link";
import type { ReactNode } from "react";
import MiniMonth from "./MiniMonth";
import { fmtDate, fmtTime, money } from "./Shell";
import { deskRows, deskTotals, hoursToReview, pastUnresolved, type DeskHours, type DeskOffer, type DeskReq } from "@/lib/labor-home";
import { addDays } from "@/lib/production-home";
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

export default async function CrewDeskHome({ notices, sb, laborOrg, orgName, kind, todo, todoError, today, todayFallback }: {
  /** The notifications box, placed under the calendar on phones and first elsewhere. */ notices?: ReactNode; sb: SupabaseClient; laborOrg: string; orgName: string; kind: "labor" | "department"; todo: Act[]; todoError: boolean;
  today: string; todayFallback: boolean }) {
  // Lists are bounded (Supabase returns at most 1,000 rows); tiles use exact counts from the database where a list is cut.
  const REQ_LIMIT = 100, PAST_DAYS = 60;
  const past = addDays(today, -PAST_DAYS);
  const reqCols = "id, event_id, position, work_date, call_time, headcount, status, labor_org, events(name, venue, city)";
  const [reqQ, pastQ, hoursQ, gigQ, invQ, rosterQ, moneyQ, offQf] = await Promise.all([
    sb.from("staffing_requests").select(reqCols, { count: "exact" })
      .eq("labor_org", laborOrg).in("status", ["routed", "filled"]).gte("work_date", today).order("work_date").order("call_time").limit(REQ_LIMIT),
    sb.from("staffing_requests").select(reqCols, { count: "exact" })
      .eq("labor_org", laborOrg).eq("status", "routed").lt("work_date", today).gte("work_date", past).order("work_date", { ascending: false }).limit(50),
    // Only this labor org's crew (production staff can also read outside providers' hours): filtered in the query so the count is exact.
    sb.from("worked_hours").select("offer_id, event_id, hours, status, submitted_at, offers!inner(staffing_requests!inner(labor_org, position, work_date)), events(name)", { count: "exact" })
      .eq("status", "submitted").eq("offers.staffing_requests.labor_org", laborOrg).order("submitted_at").limit(8),
    sb.from("gigs").select("id, event_id, rate, status, gig_applications(status), staffing_requests(position, work_date), events(name)", { count: "exact" })
      .eq("labor_org", laborOrg).eq("status", "open").order("created_at").limit(20),
    sb.from("crew_invoices").select("id, number, total, status, created_at", { count: "exact" }).eq("labor_org", laborOrg).eq("status", "sent").order("created_at").limit(5),
    sb.from("labor_roster").select("user_id", { count: "exact", head: true }).eq("labor_org", laborOrg),
    // Money (crew invoices, pay rates) only for people who handle this org's crew money: the same rule as Billing and the crew_invoices policy.
    sb.rpc("handles_crew", { p_org: laborOrg }),
    sb.rpc("my_features_off"),
  ]);
  const canMoney = !moneyQ.error && moneyQ.data === true;
  // Respect Feature Management like the menu does: no Gigs links or section when Gigs is switched off for this account.
  // If the lookup fails, treat Gigs as off (a switched-off feature must not reappear because of an error).
  const gigsOn = !offQf.error && !((offQf.data as string[] | null) ?? []).includes("gigs");
  const reqs = (reqQ.data ?? []) as unknown as DeskReq[];
  const pastReqs = (pastQ.data ?? []) as unknown as DeskReq[];
  const ids = [...reqs, ...pastReqs].map((r) => r.id);
  const offQ = ids.length ? await sb.from("offers").select("request_id, status", { count: "exact" }).in("request_id", ids) : { data: [], error: null, count: 0 };
  const offers = (offQ.data ?? []) as DeskOffer[];
  // A short offers load (API row cap) would understate crew: treat it as a failed load.
  const offShort = !offQ.error && (offQ.count ?? offers.length) > offers.length;
  const staffErr = !!(reqQ.error || offQ.error || offShort);
  const rows = staffErr ? [] : deskRows(reqs, offers, laborOrg, today);
  const t = deskTotals(rows);
  const reqTotal = reqQ.count ?? reqs.length;
  const reqMore = reqTotal > reqs.length;
  const pastErr = !!(pastQ.error || offQ.error || offShort);
  const unresolved = pastErr ? [] : pastUnresolved(pastReqs, offers, laborOrg, today, past);
  const hours = hoursToReview((hoursQ.data ?? []) as unknown as DeskHours[], laborOrg);
  const hoursCount = hoursQ.count ?? hours.length;
  const gigs = ((gigQ.data ?? []) as unknown as Gig[]).map((g) => ({ ...g, applied: (g.gig_applications ?? []).filter((a) => a.status === "applied").length }));
  const applicants = gigs.reduce((n, g) => n + g.applied, 0);
  const gigMore = (gigQ.count ?? gigs.length) > gigs.length;
  const invs = (invQ.data ?? []) as CInv[];
  const invCount = invQ.count ?? invs.length;
  const tile = (label: string, value: string | number, href: string, hot: boolean, testid: string) => (
    <Link href={href} className={`ph-tile${hot ? " hot" : ""}`} data-testid={testid}><span>{label}</span><b>{value}</b></Link>);
  const roster = kind === "labor" ? "Crew Roster" : "Staff Roster";

  const calendar = (where: "side" | "phone") => (
    <MiniMonth where={where} today={today} href="/schedule?mode=crew" linkLabel="Crew Schedule" mainLabel="Every seat offered or filled" needLabel="Seats to fill"
      main={rows.filter((r) => r.open <= 0).map((r) => r.work_date)} need={rows.filter((r) => r.open > 0).map((r) => r.work_date)}
      error={staffErr ? "staffing requests" : null} />
  );
  return (
    <div className="ph" id="dashboard-calendar" data-testid="crew-desk">
      {calendar("phone")}
      {notices}
      {todayFallback && <div className="flash small" role="status" data-testid="clock-fallback">Couldn&apos;t read the platform date; &quot;today&quot; uses the default platform time zone (Chicago).</div>}
      <div className="ph-glance" data-testid="desk-glance">
        {tile("Action required", todoError ? "—" : todo.length, "/notifications", !todoError && todo.length > 0, "tile-actions")}
        {tile(reqMore ? `Seats to fill (next ${REQ_LIMIT} requests)` : "Seats to fill", staffErr ? "—" : t.openSeats, "#desk-requests", !staffErr && t.openSeats > 0, "tile-open")}
        {tile("Past requests still open", pastErr ? "—" : unresolved.length, "#desk-past", !pastErr && unresolved.length > 0, "tile-past")}
        {tile("Waiting on crew", staffErr ? "—" : t.waiting, "#desk-requests", false, "tile-waiting")}
        {tile("Hours to review", hoursQ.error ? "—" : hoursCount, "#desk-hours", !hoursQ.error && hoursCount > 0, "tile-hours")}
        {gigsOn && tile(gigMore ? "Gig applicants (first 20 gigs)" : "Gig applicants", gigQ.error ? "—" : applicants, "#desk-gigs", !gigQ.error && applicants > 0, "tile-gigs")}
        {canMoney && tile("Crew invoices to pay", invQ.error ? "—" : invCount, "/billing", !invQ.error && invCount > 0, "tile-invoices")}
        {tile(kind === "labor" ? "Crew on roster" : "Crew on list", rosterQ.error ? "—" : rosterQ.count ?? 0, "/crew", false, "tile-roster")}
      </div>

      <div className="ph-cols">
        <div className="ph-main">
          <section className="box ph-lead" id="desk-requests" data-testid="desk-requests" aria-labelledby="desk-req-h">
            <div className="bh"><h2 id="desk-req-h">Requests to staff</h2><span className="small mut">Routed to {orgName}</span><Link className="ph-more" href="/schedule?mode=crew">Crew Schedule</Link></div>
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
                {reqTotal > 12 && <div className="small mut" data-testid="desk-more">And {reqTotal - Math.min(rows.length, 12)} more on the <Link href="/schedule?mode=crew">Crew Schedule</Link>.</div>}
              </div>)}
          </section>

          <section className="box sec" data-testid="desk-actions" aria-labelledby="desk-a-h">
            <div className="bh"><h2 id="desk-a-h">Action required</h2>{todo.length > 5 && <Link className="ph-more" href="/notifications">All {todo.length}</Link>}</div>
            {todoError ? <LoadError what="your to-do list" /> : todo.length === 0 ? <div className="empty">Nothing waiting on you.</div> : (
              <div className="list">{todo.slice(0, 5).map((a, i) => (
                <Link key={i} href={a.link} className="hrow" data-testid="home-action"><span><b>{a.title}</b><div className="small mut">{a.event_name}{a.due ? ` · ${a.due < today ? "overdue" : fmtDate(a.due)}` : ""}</div></span></Link>))}</div>)}
          </section>

          <section className="box sec" id="desk-past" data-testid="desk-past" aria-labelledby="desk-p-h">
            <div className="bh"><h2 id="desk-p-h">Past requests still open</h2><span className="small mut">Last {PAST_DAYS} days, not filled</span></div>
            {pastErr ? <LoadError what="past requests" /> : unresolved.length === 0 ? <div className="empty">Nothing left open from past shows.</div> : (
              <div className="list">{unresolved.slice(0, 8).map((r) => (
                <Link key={r.id} href={`/events/${r.event_id}`} className="hrow" data-testid="desk-past-row">
                  <span><b>{r.position}</b><div className="small mut">{r.events?.name ?? "Show"} · {fmtDate(r.work_date)}</div></span>
                  <span className="ph-acts"><span className="small">{r.confirmed} of {r.headcount} confirmed</span><span className="chip red">Work date passed</span></span>
                </Link>))}
                {unresolved.length > 8 && <div className="small mut">And {unresolved.length - 8} more.</div>}
              </div>)}
          </section>

          <section className="box sec" id="desk-hours" data-testid="desk-hours" aria-labelledby="desk-h-h">
            <div className="bh"><h2 id="desk-h-h">Hours to review</h2></div>
            {hoursQ.error ? <LoadError what="submitted hours" /> : hours.length === 0 ? <div className="empty">No hours waiting for review.</div> : (
              <div className="list">{hours.map((h) => (
                <Link key={h.offer_id} href={`/events/${h.event_id}`} className="hrow" data-testid="desk-hour">
                  <span><b>{h.offers?.staffing_requests?.position ?? "Crew"}</b><div className="small mut">{h.events?.name ?? "Show"} · {h.offers?.staffing_requests ? fmtDate(h.offers.staffing_requests.work_date) : ""}</div></span>
                  <span className="ph-acts"><b>{h.hours ?? "—"} h</b><span className="chip amber">Submitted</span></span>
                </Link>))}</div>)}
          </section>

          {gigsOn && <section className="box sec" id="desk-gigs" data-testid="desk-gigs" aria-labelledby="desk-g-h">
            <div className="bh"><h2 id="desk-g-h">Open gigs</h2>{kind === "labor" && <Link className="ph-more" href="/gigs">Gigs</Link>}</div>
            {gigQ.error ? <LoadError what="open gigs" /> : gigs.length === 0 ? <div className="empty">No open gigs posted.</div> : (
              <div className="list">{gigs.map((g) => (
                <Link key={g.id} href={`/events/${g.event_id}`} className="hrow" data-testid="desk-gig">
                  <span><b>{g.staffing_requests?.position ?? "Gig"}</b><div className="small mut">{g.events?.name ?? "Show"}{g.staffing_requests ? ` · ${fmtDate(g.staffing_requests.work_date)}` : ""}{canMoney ? ` · ${money(g.rate)}/h` : ""}</div></span>
                  <span className="ph-acts">{g.applied > 0 ? <span className="chip blue">{g.applied} applied</span> : <span className="chip">No applicants yet</span>}</span>
                </Link>))}</div>)}
          </section>}
        </div>

        <aside className="ph-side">
          {calendar("side")}
          <section className="box sec" aria-labelledby="desk-t-h">
            <div className="bh"><h2 id="desk-t-h">{kind === "labor" ? "Labor provider workstation" : "Labor department workstation"}</h2><span className="small mut">{orgName}</span></div>
            <nav className="ph-tools" aria-label="Crew tools" data-testid="desk-tools">
              <Link href="/crew">{roster}</Link><Link href="/schedule?mode=crew">Crew Schedule</Link>{kind === "labor" && gigsOn && <Link href="/gigs">Gigs</Link>}
              {canMoney && <Link href="/billing">Billing</Link>}<Link href="/find">Find freelancers</Link><Link href="/history">History</Link>
            </nav>
          </section>
          {canMoney && <section className="box sec" data-testid="desk-invoices" aria-labelledby="desk-i-h">
            <div className="bh"><h2 id="desk-i-h">Crew invoices</h2><Link className="ph-more" href="/billing">Billing</Link></div>
            {invQ.error ? <LoadError what="crew invoices" /> : invs.length === 0 ? <div className="empty">No crew invoices waiting.</div> : (
              <div className="list">{invs.slice(0, 5).map((i) => (
                <Link key={i.id} href="/billing" className="hrow" data-testid="desk-invoice"><span><b>{i.number}</b><div className="small mut">Received {fmtDate(i.created_at.slice(0, 10))}</div></span><span className="ph-acts"><b>{money(i.total)}</b></span></Link>))}
                {invCount > invs.length && <div className="small mut">And {invCount - invs.length} more in <Link href="/billing">Billing</Link>.</div>}</div>)}
          </section>}
        </aside>
      </div>
    </div>
  );
}
