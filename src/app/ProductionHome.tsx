import Link from "next/link";
import type { ReactNode } from "react";
import ShowRows from "./ShowRows";
import MiniMonth, { datesInMonth } from "./MiniMonth";
import { Chip, fmtDate, fmtTime, money } from "./Shell";
import { crewCount, quotePipeline, recentWraps, staffingGaps, upcomingShows, type ProdEvent, type ProdOffer, type ProdQuote, type ProdReq } from "@/lib/production-home";
import type { SupabaseClient } from "@supabase/supabase-js";
import "./phome.css";

// Production company dashboard (office staff). Built from the tables the event workspace, Quote requests, Warehouse and
// Crew pages already read, through the same row-level security; no new data. A failed query shows an error, never an
// empty state. Company theme colors are kept (no global theme change); only layout, 4px corners and type are added.
type Act = { kind: string; title: string; event_name: string; link: string; due: string | null };
type QR = { id: string; status: string; briefs: { id: string; title: string; start_date: string | null; deadline: string | null; orgs: { name: string } | null } | null };
type Short = { event_id: string; event_name: string; start_date: string; item_name: string; short: number };

const activeShow = (e: { status: string }) => !["cancelled", "canceled"].includes(e.status.toLowerCase());
function LoadError({ what }: { what: string }) {
  return <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load {what}. Refresh the page to try again.</div>;
}
const STAGE = { not_routed: ["Not routed", "amber"], with_labor: ["With labor", "blue"] } as const;

export default async function ProductionHome({ notices, sb, orgId, orgName, todo, todoError, events, eventsError, today, todayFallback, unread, seesGear, gearError = false }: {
  /** The notifications box, placed under the calendar on phones and first elsewhere. */ notices?: ReactNode; sb: SupabaseClient; orgId: string; orgName: string; todo: Act[]; todoError: boolean; events: ProdEvent[]; eventsError: boolean;
  today: string; todayFallback: boolean; unread: number | null; seesGear: boolean;
  /** The gear-access check (sees_gear) itself failed: show that, instead of silently treating it as "no gear access". */
  gearError?: boolean }) {
  const shows = upcomingShows(events, orgId, today);
  // Shows past the two-week window stay reachable here.
  const soon = new Set(shows.map((e) => e.id));
  const later = upcomingShows(events, orgId, today, 3650).filter((e) => !soon.has(e.id) && activeShow(e));
  const wraps = recentWraps(events, orgId, today);
  const ownIds = events.filter((e) => e.production_org === orgId).map((e) => e.id);
  const upIds = shows.map((e) => e.id);
  const none = Promise.resolve({ data: [], error: null });
  const [reqsQ, offersQ, quotesQ, qrQ, shortQ] = await Promise.all([
    upIds.length ? sb.from("staffing_requests").select("id, event_id, position, work_date, call_time, headcount, status, labor_org").in("event_id", upIds).order("work_date") : none,
    upIds.length ? sb.from("offers").select("request_id, status").in("event_id", upIds).in("status", ["sent", "confirmed"]) : none,
    ownIds.length ? sb.from("quotes").select("id, event_id, title, amount, status").in("event_id", ownIds).in("status", ["draft", "sent", "changes"]) : none,
    sb.from("quote_requests").select("id, status, briefs(id, title, start_date, deadline, orgs(name))").eq("production_org", orgId).eq("status", "requested"),
    seesGear ? sb.rpc("warehouse_shortages", { p_org: orgId }) : none,
  ]);
  const reqs = (reqsQ.data ?? []) as ProdReq[];
  const offers = (offersQ.data ?? []) as ProdOffer[];
  const staffErr = !!(reqsQ.error || offersQ.error);
  const gaps = staffErr ? [] : staffingGaps(reqs, offers, today);
  // Quotes are looked up for the shows we produce; if the shows failed to load, an empty quote list is not "no quotes".
  const quotesErr = !!quotesQ.error || eventsError;
  const { awaiting, drafts } = quotePipeline((quotesQ.data ?? []) as ProdQuote[]);
  const asks = (qrQ.data ?? []) as unknown as QR[];
  const shorts = (shortQ.data ?? []) as Short[];
  const evName = new Map(events.map((e) => [e.id, e.name]));
  const openSeats = gaps.reduce((n, g) => n + g.open, 0);
  const tile = (label: string, value: string | number, href: string, hot: boolean, testid: string) => (
    <Link href={href} className={`ph-tile${hot ? " hot" : ""}`} data-testid={testid}><span>{label}</span><b>{value}</b></Link>);

  const calendar = (where: "side" | "phone") => (
    <MiniMonth where={where} today={today} href="/schedule?mode=crew" linkLabel="Crew Schedule" mainLabel="Show day" needLabel="Crew needed"
      main={events.filter((e) => e.production_org === orgId && activeShow(e)).flatMap((e) => datesInMonth(e.start_date, e.end_date, today.slice(0, 7)))}
      need={gaps.map((g) => g.work_date)} error={eventsError ? "your shows" : staffErr ? "staffing requests" : null} />
  );
  return (
    <div className="ph" id="dashboard-calendar" data-testid="production-home">
      {calendar("phone")}
      {notices}
      {todayFallback && <div className="flash small" role="status" data-testid="clock-fallback">Couldn&apos;t read the platform date; &quot;today&quot; uses the default platform time zone (Chicago).</div>}
      <div className="ph-glance" data-testid="ph-glance">
        {tile("Action required", todoError ? "—" : todo.length, "/notifications", !todoError && todo.length > 0, "tile-actions")}
        {tile("Shows next 14 days", eventsError ? "—" : shows.length, "/#upcoming-shows", false, "tile-shows")}
        {tile("Open crew positions", staffErr || eventsError ? "—" : openSeats, "#ph-staffing", !staffErr && openSeats > 0, "tile-staffing")}
        {tile("Quotes out", quotesErr ? "—" : awaiting.length, "#ph-quotes", false, "tile-quotes")}
        {tile("New quote requests", qrQ.error ? "—" : asks.length, "/requests", !qrQ.error && asks.length > 0, "tile-requests")}
        {seesGear && tile("Gear shortages", shortQ.error ? "—" : shorts.length, "/warehouse", !shortQ.error && shorts.length > 0, "tile-gear")}
        {!seesGear && gearError && <div className="ph-tile" data-testid="tile-gear"><span>Gear shortages</span><b>—</b></div>}
        {tile("Unread notices", unread ?? "—", "/notifications", false, "tile-unread")}
      </div>

      <div className="ph-cols">
        <div className="ph-main">
          <section className="box ph-lead" id="upcoming-shows" data-testid="ph-schedule" aria-labelledby="ph-sched-h">
            <div className="bh"><h2 id="ph-sched-h">Production schedule</h2><span className="small mut">Next 14 days</span><Link className="ph-more" href="/schedule?mode=crew">Crew Schedule</Link></div>
            {eventsError ? <LoadError what="your shows" /> : shows.length === 0 ? <div className="empty">No shows in the next two weeks. <Link href="/requests">Check quote requests</Link>.</div> : (
              <div className="list">{shows.map((e) => {
                const c = crewCount(e.id, reqs, offers);
                const running = e.start_date <= today;
                return (
                  <div key={e.id} className="ph-show" data-testid="ph-show">
                    <div className="ph-date" aria-hidden="true"><b>{new Date(`${e.start_date}T12:00:00`).toLocaleDateString("en-US", { month: "short" })}</b><span>{e.start_date.slice(8)}</span></div>
                    <div className="ph-show-body">
                      <div className="row"><Link href={`/events/${e.id}`} className="ph-show-name">{e.name}</Link><Chip s={e.status} />{running && <span className="chip green" data-testid="ph-live">On site now</span>}</div>
                      <div className="small mut">{fmtDate(e.start_date)}{e.end_date !== e.start_date ? ` to ${fmtDate(e.end_date)}` : ""}{e.venue ? ` · ${e.venue}` : ""}{e.city ? `, ${e.city}` : ""}</div>
                      <div className="small" data-testid="ph-crew">{staffErr ? "Crew status unavailable" : c.need === 0 ? "No crew requested yet" : `Crew ${c.have} of ${c.need} confirmed`}</div>
                      <nav className="ph-links" aria-label={`${e.name} workspace`}>
                        <Link href={`/events/${e.id}`}>Show</Link>{seesGear && <Link href={`/events/${e.id}/gear`}>Gear list</Link>}
                        <Link href={`/events/${e.id}/sheet`}>Show sheet</Link><Link href={`/events/${e.id}/day`}>Day-of</Link>
                      </nav>
                    </div>
                  </div>);
              })}</div>
            )}
            {!eventsError && later.length > 0 && <details className="ph-moreshows" data-testid="ph-later"><summary>Later shows ({later.length})</summary><ShowRows shows={later} first={later.length} /></details>}
          </section>

          <section className="box sec" data-testid="ph-actions" aria-labelledby="ph-act-h">
            <div className="bh"><h2 id="ph-act-h">Action required</h2>{todo.length > 5 && <Link className="ph-more" href="/notifications">All {todo.length}</Link>}</div>
            {todoError ? <LoadError what="your to-do list" /> : todo.length === 0 ? <div className="empty">Nothing waiting on you.</div> : (
              <div className="list">{todo.slice(0, 5).map((a, i) => (
                <Link key={i} href={a.link} className="hrow" data-testid="home-action"><span><b>{a.title}</b><div className="small mut">{a.event_name}{a.due ? ` · ${a.due < today ? "overdue" : fmtDate(a.due)}` : ""}</div></span></Link>))}</div>)}
          </section>

          <section className="box sec" id="ph-staffing" data-testid="ph-staffing" aria-labelledby="ph-staff-h">
            <div className="bh"><h2 id="ph-staff-h">Staffing needs</h2><Link className="ph-more" href="/crew">Staff roster</Link></div>
            {eventsError || staffErr ? <LoadError what="staffing requests" /> : gaps.length === 0 ? <div className="empty">Every position in the next two weeks is covered.</div> : (
              <div className="list">{gaps.slice(0, 8).map((g) => (
                <Link key={g.id} href={`/events/${g.event_id}`} className="hrow" data-testid="ph-gap">
                  <span><b>{g.position}</b><div className="small mut">{evName.get(g.event_id)} · {fmtDate(g.work_date)} · call {fmtTime(g.call_time)}</div></span>
                  <span className="ph-acts"><span className="small">{g.confirmed} of {g.headcount} confirmed</span><span className={`chip ${STAGE[g.stage][1]}`}>{STAGE[g.stage][0]}</span></span>
                </Link>))}
                {gaps.length > 8 && <div className="small mut">And {gaps.length - 8} more on the show pages.</div>}
              </div>)}
          </section>

          <section className="box sec" id="ph-quotes" data-testid="ph-quotes" aria-labelledby="ph-q-h">
            <div className="bh"><h2 id="ph-q-h">Clients and quotes</h2><Link className="ph-more" href="/requests">Quote requests</Link></div>
            {qrQ.error ? <LoadError what="quote requests" /> : asks.length > 0 && (
              <div className="list">{asks.map((r) => (
                <Link key={r.id} href="/requests" className="hrow" data-testid="ph-request">
                  <span><b>{r.briefs?.title ?? "Quote request"}</b><div className="small mut">{r.briefs?.orgs?.name ?? "Planner"}{r.briefs?.start_date ? ` · show ${fmtDate(r.briefs.start_date)}` : ""}</div></span>
                  <span className="ph-acts">{r.briefs?.deadline && <span className={`chip ${r.briefs.deadline < today ? "red" : "amber"}`}>{r.briefs.deadline < today ? "Past due" : `Quote by ${fmtDate(r.briefs.deadline)}`}</span>}<span className="chip blue">New request</span></span>
                </Link>))}</div>)}
            {quotesErr ? <LoadError what="quotes" /> : (
              <div className="list">{[...awaiting, ...drafts].map((q) => (
                <Link key={q.id} href={`/events/${q.event_id}`} className="hrow" data-testid="ph-quote">
                  <span><b>{q.title}</b><div className="small mut">{evName.get(q.event_id)}</div></span>
                  <span className="ph-acts"><b>{money(q.amount)}</b><span className={`chip ${q.status === "draft" ? "" : q.status === "changes" ? "red" : "amber"}`}>{q.status === "draft" ? "Draft" : q.status === "changes" ? "Changes requested" : "Waiting on client"}</span></span>
                </Link>))}</div>)}
            {!qrQ.error && !quotesErr && asks.length === 0 && awaiting.length + drafts.length === 0 && <div className="empty">No open quotes or requests.</div>}
          </section>
        </div>

        <aside className="ph-side">
          {calendar("side")}
          <section className="box sec" aria-labelledby="ph-tools-h">
            <div className="bh"><h2 id="ph-tools-h">Production workstation</h2><span className="small mut">{orgName}</span></div>
            <nav className="ph-tools" aria-label="Production tools" data-testid="ph-tools">
              <Link href="/requests">Quote requests</Link><Link href="/crew">Staff roster</Link><Link href="/find">Find freelancers</Link>
              {seesGear && <Link href="/warehouse">Warehouse</Link>}{seesGear && <Link href="/rentals">Rentals</Link>}
              <Link href="/evaluations">Evaluations</Link><Link href="/tasks">Checklists</Link><Link href="/history">History</Link>
            </nav>
          </section>
          {!seesGear && gearError && (
            <section className="box sec" data-testid="ph-gear" aria-labelledby="ph-gear-h">
              <div className="bh"><h2 id="ph-gear-h">Gear and rentals</h2></div><LoadError what="your gear access" />
            </section>)}
          {seesGear && (
            <section className="box sec" data-testid="ph-gear" aria-labelledby="ph-gear-h">
              <div className="bh"><h2 id="ph-gear-h">Gear and rentals</h2><Link className="ph-more" href="/warehouse">Warehouse</Link></div>
              {shortQ.error ? <LoadError what="gear availability" /> : shorts.length === 0 ? <div className="empty">No shortages on upcoming gear lists.</div> : (
                <div className="list">{shorts.slice(0, 6).map((x, i) => (
                  <Link key={i} href={`/events/${x.event_id}/gear`} className="hrow" data-testid="ph-short"><span><b>{x.item_name}</b><div className="small mut">{x.event_name} · {fmtDate(x.start_date)}</div></span><span className="chip red">Short {x.short}</span></Link>))}
                  <Link className="btn sm" href="/rentals">Request rentals</Link></div>)}
            </section>)}
          <section className="box sec" data-testid="ph-wrap" aria-labelledby="ph-wrap-h">
            <div className="bh"><h2 id="ph-wrap-h">Wrap up</h2><Link className="ph-more" href="/history">History</Link></div>
            {eventsError ? <LoadError what="your shows" /> : wraps.length === 0 ? <div className="empty">No shows ended in the last 30 days.</div> : (
              <div className="list">{wraps.slice(0, 5).map((e) => (
                <div key={e.id} className="hrow" data-testid="ph-wrap-show"><span><b>{e.name}</b><div className="small mut">Ended {fmtDate(e.end_date)}</div></span>
                  <span className="ph-acts"><Link className="btn sm" href={`/events/${e.id}/wrap`}>Wrap</Link><Link className="btn sm" href={`/events/${e.id}/recap`}>Recap</Link></span></div>))}</div>)}
          </section>
        </aside>
      </div>
    </div>
  );
}
