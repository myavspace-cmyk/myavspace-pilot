import Link from "next/link";
import type { ReactNode } from "react";
import ShowRows from "./ShowRows";
import MiniMonth, { datesInMonth } from "./MiniMonth";
import { fmtDate, money } from "./Shell";
import { recentWraps, upcomingShows, type ProdEvent } from "@/lib/production-home";
import type { SupabaseClient } from "@supabase/supabase-js";
import "./phome.css";

// Event planner home: upcoming shows, quote requests (briefs) and responses, quotes and changes waiting for the planner's
// decision, invoices to pay, recent shows. Same tables and row-level security as Quote requests, the show page and Money.
type Act = { kind: string; title: string; event_name: string; link: string; due: string | null };
type PEv = ProdEvent & { planner_org?: string; production: { name: string } | null };
type Brief = { id: string; title: string; start_date: string | null; deadline: string | null; status: string; quote_requests: { status: string }[] | null };
type Q = { id: string; event_id: string; title: string; amount: number; status: string };
type CR = { id: string; event_id: string; title: string; status: string };
type Inv = { id: string; number: string; total: number; status: string; due_date: string | null; event_id: string };

const activeShow = (e: { status: string }) => !["cancelled", "canceled"].includes(e.status.toLowerCase());
function LoadError({ what }: { what: string }) {
  return <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load {what}. Refresh the page to try again.</div>;
}

export default async function PlannerHome({ notices, sb, orgId, orgName, todo, todoError, events, eventsError, today, todayFallback }: {
  /** The notifications box, placed under the calendar on phones and first elsewhere. */ notices?: ReactNode; sb: SupabaseClient; orgId: string; orgName: string; todo: Act[]; todoError: boolean; events: PEv[]; eventsError: boolean; today: string; todayFallback: boolean }) {
  // upcomingShows/recentWraps filter on production_org; for a planner the owning org is planner_org.
  const mine = events.filter((e) => e.planner_org === orgId).map((e) => ({ ...e, production_org: orgId }));
  const shows = upcomingShows(mine, orgId, today, 30);
  const coming = upcomingShows(mine, orgId, today, 3650).filter(activeShow);
  const past = recentWraps(mine, orgId, today, 30);
  const ids = mine.map((e) => e.id);
  const none = Promise.resolve({ data: [], error: null, count: 0 });
  const [briefQ, quoteQ, crQ, invQ] = await Promise.all([
    sb.from("briefs").select("id, title, start_date, deadline, status, quote_requests(status)", { count: "exact" }).eq("planner_org", orgId).eq("status", "open").order("created_at", { ascending: false }).limit(10),
    ids.length ? sb.from("quotes").select("id, event_id, title, amount, status", { count: "exact" }).in("event_id", ids).eq("status", "sent").limit(20) : none,
    ids.length ? sb.from("change_requests").select("id, event_id, title, status", { count: "exact" }).in("event_id", ids).eq("status", "proposed").limit(20) : none,
    ids.length ? sb.from("invoices").select("id, number, total, status, due_date, event_id", { count: "exact" }).in("event_id", ids).eq("status", "sent").order("due_date").limit(10) : none,
  ]);
  const briefs = (briefQ.data ?? []) as unknown as Brief[];
  const quotes = (quoteQ.data ?? []) as Q[];
  const changes = (crQ.data ?? []) as CR[];
  const invs = (invQ.data ?? []) as Inv[];
  const name = new Map(mine.map((e) => [e.id, e.name]));
  // Shows are the parent of quotes, changes and invoices: if shows failed, those lists are unknown, not empty.
  const evErr = eventsError;
  const decErr = evErr || !!quoteQ.error || !!crQ.error;
  const decide = (quoteQ.count ?? quotes.length) + (crQ.count ?? changes.length);
  const briefTotal = briefQ.count ?? briefs.length;
  const invErr = evErr || !!invQ.error;
  const invTotal = invQ.count ?? invs.length;
  const owed = invs.reduce((a, i) => a + Number(i.total), 0);
  const partial = invTotal > invs.length;
  const tile = (label: string, value: string | number, href: string, hot: boolean, testid: string) => (
    <Link href={href} className={`ph-tile${hot ? " hot" : ""}`} data-testid={testid}><span>{label}</span><b>{value}</b></Link>);

  const calendar = (where: "side" | "phone") => (
    <MiniMonth where={where} today={today} mainLabel="Show day" needLabel="Quotes due"
      main={mine.filter(activeShow).flatMap((e) => datesInMonth(e.start_date, e.end_date, today.slice(0, 7)))}
      need={briefs.flatMap((b) => b.deadline ? [b.deadline] : [])} error={eventsError ? "your shows" : briefQ.error ? "quote requests" : null} />
  );
  return (
    <div className="ph" id="dashboard-calendar" data-testid="planner-home">
      {calendar("phone")}
      {notices}
      {todayFallback && <div className="flash small" role="status" data-testid="clock-fallback">Couldn&apos;t read the platform date; &quot;today&quot; uses the default platform time zone (Chicago).</div>}
      <div className="ph-glance">
        {tile("Action required", todoError ? "—" : todo.length, "/notifications", !todoError && todo.length > 0, "tile-actions")}
        {tile("Shows next 30 days", eventsError ? "—" : shows.length, "/#upcoming-shows", false, "tile-shows")}
        {tile("Decisions waiting", decErr ? "—" : decide, "#pl-decide", !decErr && decide > 0, "tile-decide")}
        {tile("Open quote requests", briefQ.error ? "—" : briefTotal, "/requests", false, "tile-briefs")}
        {tile("Invoices to pay", invErr ? "—" : invTotal, "#pl-invoices", !invErr && invTotal > 0, "tile-invoices")}
      </div>
      <div className="ph-cols">
        <div className="ph-main">
          <section className="box ph-lead" id="pl-decide" data-testid="pl-decide" aria-labelledby="pl-d-h">
            <div className="bh"><h2 id="pl-d-h">Waiting for your decision</h2></div>
            {decErr ? <LoadError what={evErr ? "your shows, so quotes and changes can't be listed" : "quotes and changes"} /> : decide === 0 ? <div className="empty">Nothing waiting for your approval.</div> : (
              <div className="list">
                {quotes.map((q) => <Link key={q.id} href={`/events/${q.event_id}/money`} className="hrow" data-testid="pl-quote"><span><b>{q.title}</b><div className="small mut">{name.get(q.event_id)} · quote</div></span>
                  <span className="ph-acts"><b>{money(q.amount)}</b><span className="chip amber">Review quote</span></span></Link>)}
                {decide > quotes.length + changes.length && <div className="small mut" data-testid="pl-decide-more">Showing {quotes.length + changes.length} of {decide}. Open each show for the rest.</div>}
                {changes.map((c) => <Link key={c.id} href={`/events/${c.event_id}`} className="hrow" data-testid="pl-change"><span><b>{c.title}</b><div className="small mut">{name.get(c.event_id)} · change</div></span>
                  <span className="ph-acts"><span className="chip amber">Review change</span></span></Link>)}
              </div>)}
          </section>

          <section className="box sec" data-testid="ph-actions" aria-labelledby="pl-a-h">
            <div className="bh"><h2 id="pl-a-h">Action required</h2></div>
            {todoError ? <LoadError what="your to-do list" /> : todo.length === 0 ? <div className="empty">Nothing waiting on you.</div> : (
              <div className="list">{todo.slice(0, 5).map((a, i) => <Link key={i} href={a.link} className="hrow" data-testid="home-action"><span><b>{a.title}</b><div className="small mut">{a.event_name}{a.due ? ` · ${a.due < today ? "overdue" : fmtDate(a.due)}` : ""}</div></span></Link>)}</div>)}
          </section>
          <section className="box sec" id="upcoming-shows" data-testid="pl-shows" aria-labelledby="pl-s-h">
            <div className="bh"><h2 id="pl-s-h">Your shows</h2><Link className="ph-more" href="/history">History</Link></div>
            {eventsError ? <LoadError what="your shows" /> : coming.length === 0 ? <div className="empty">No current shows. <Link href="/find-av">Find AV services</Link>.</div>
              : <ShowRows shows={coming.map((e) => ({ ...e, note: (e as PEv).production?.name ?? "Production not set" }))} />}
          </section>
          <section className="box sec" data-testid="pl-briefs" aria-labelledby="pl-b-h">
            <div className="bh"><h2 id="pl-b-h">Quote requests</h2><Link className="ph-more" href="/requests">All requests</Link></div>
            {briefQ.error ? <LoadError what="quote requests" /> : briefs.length === 0 ? <div className="empty">No open requests. <Link href="/find-av">Ask companies for quotes</Link>.</div> : (
              <div className="list">{briefs.map((b) => { const rs = b.quote_requests ?? []; const quoted = rs.filter((r) => r.status === "quoted").length;
                return <Link key={b.id} href="/requests" className="hrow" data-testid="pl-brief"><span><b>{b.title}</b><div className="small mut">{b.start_date ? `Show ${fmtDate(b.start_date)}` : "Date not set"}{b.deadline ? ` · quotes due ${fmtDate(b.deadline)}` : ""}</div></span>
                  <span className="ph-acts"><span className="small">{quoted} of {rs.length} quoted</span>{quoted > 0 && <span className="chip blue">Compare quotes</span>}</span></Link>; })}
                {briefTotal > briefs.length && <div className="small mut">And {briefTotal - briefs.length} more in <Link className="linkbtn" href="/requests">Quote requests</Link>.</div>}</div>)}
          </section>
        </div>
        <aside className="ph-side">
          {calendar("side")}
          <section className="box sec" aria-labelledby="pl-t-h"><div className="bh"><h2 id="pl-t-h">Event planner workstation</h2><span className="small mut">{orgName}</span></div>
            <nav className="ph-tools" aria-label="Planner tools"><Link href="/find-av">Find AV services</Link><Link href="/requests">Quote requests</Link><Link href="/tasks">Checklists</Link><Link href="/history">History</Link></nav>
          </section>
          <section className="box sec" id="pl-invoices" data-testid="pl-invoices" aria-labelledby="pl-i-h">
            <div className="bh"><h2 id="pl-i-h">Invoices to pay</h2><Link className="ph-more" href="/billing">Billing</Link></div>
            {invErr ? <LoadError what={evErr ? "your shows, so invoices can't be listed" : "invoices"} /> : invs.length === 0 ? <div className="empty">No invoices waiting.</div> : (
              <div className="list">{invs.map((i) => <Link key={i.id} href={`/events/${i.event_id}/money`} className="hrow" data-testid="pl-invoice"><span><b>{i.number}</b><div className="small mut">{name.get(i.event_id)}{i.due_date ? ` · due ${fmtDate(i.due_date)}` : ""}</div></span>
                <span className="ph-acts"><b>{money(i.total)}</b>{i.due_date && i.due_date < today && <span className="chip red">Overdue</span>}</span></Link>)}
                <div className="small mut" data-testid="pl-owed">{partial ? `Total of the ${invs.length} shown (of ${invTotal}): ${money(owed)}. See Billing for all.` : `Open total ${money(owed)}.`} Billing is off in the pilot: pay outside MyAVSpace.</div></div>)}
          </section>
          <section className="box sec" data-testid="pl-past" aria-labelledby="pl-p-h">
            <div className="bh"><h2 id="pl-p-h">Recent shows</h2><Link className="ph-more" href="/history">History</Link></div>
            {eventsError ? <LoadError what="your shows" /> : past.length === 0 ? <div className="empty">No shows ended in the last 30 days.</div> : (
              <div className="list">{past.map((e) => <Link key={e.id} href={`/events/${e.id}/recap`} className="hrow" data-testid="pl-past-show"><span><b>{e.name}</b><div className="small mut">Ended {fmtDate(e.end_date)}</div></span></Link>)}</div>)}
          </section>
        </aside>
      </div>
    </div>
  );
}
