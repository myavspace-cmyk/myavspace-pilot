import Link from "next/link";
import { featureOn } from "@/lib/flags";
import { clashesFor, clashText, waitingFor } from "@/lib/booking-protection";
import { Chip, fmtDate, fmtTime, money } from "./Shell";
import { COMPLETION, type Pro } from "@/lib/pro";
import { effectiveCall, quizActions, upcomingCalls, waitingOffers, type CallChange, type QuizRow } from "@/lib/freelancer-home";
import { payLabel, payEstimate, payMissing, fmtPay, ESTIMATE_NOTE, type Pay } from "@/lib/pay";
import type { SupabaseClient } from "@supabase/supabase-js";
import "./fhome.css";

// Freelancer-only dashboard (Issue #12 functional spec). Reads the same authorized tables as Schedule, Hours, Invoices and Gigs;
// no new data. Other roles keep the shared home page. A failed query shows an error state, never an empty state.
type Act = { kind: string; title: string; event_name: string; link: string; due: string | null };
type Ev = { id: string; name: string; venue: string; city: string; start_date: string; end_date: string; status: string };
type W = { hours: number; status: string };
type Offer = { offer_pay: Pay; id: string; status: string; event_id: string; sent_at?: string | null; call_time: string | null; hours: number | null; location: string | null; change_pending: boolean;
  staffing_requests: { position: string; work_date: string; call_time: string; hours: number } | null; events: { name: string; venue: string; city: string } | null;
  worked_hours: W | W[] | null };
type Change = CallChange & { offer_id: string };
type Inv = { id: string; number: string; total: number; status: string; created_at: string; paid_at: string | null };
type App = { gig_id: string; status: string; created_at: string; gigs: { events: { name: string } | null; staffing_requests: { position: string; work_date: string } | null } | null };

const APP: Record<string, [string, string]> = { applied: ["Applied", "sent"], selected: ["Selected: answer the offer", "confirmed"], not_selected: ["Not selected", "declined"], withdrawn: ["Withdrawn", "draft"] };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function LoadError({ what }: { what: string }) {
  return <div className="flash err fh-err" role="alert" data-testid="load-error">Couldn&apos;t load {what}. Refresh the page to try again.</div>;
}

export default async function FreelancerHome({ sb, userId, todo, todoError, events, eventsError, today, todayFallback = false, unread, staff }: {
  sb: SupabaseClient; userId: string; todo: Act[]; todoError: boolean; events: Ev[]; eventsError: boolean; today: string;
  /** True when the platform clock (pilot_today) could not be read and `today` is the fallback date. */
  todayFallback?: boolean; unread: number | null;
  /** In-house staff (technicians on their company's own staff roster): their bookings, hours and profile, without the
   *  freelancer-only crew invoices and gig applications (staff on payroll don't invoice their company or apply to gigs). */
  staff?: { orgName: string; orgId?: string } }) {
  const [offersQ, changesQ, invsQ, appsQ, slugQ, quizQ] = await Promise.all([
    sb.from("offers").select("id, status, event_id, sent_at, call_time, hours, location, change_pending, offer_pay(pay_rate, pay_unit), staffing_requests(position, work_date, call_time, hours, labor_org), events(name, venue, city), worked_hours(hours, status)", { count: "exact" })
      .eq("freelancer_id", userId).in("status", ["sent", "confirmed"]),
    sb.from("call_changes").select("offer_id, prev_call, prev_hours, prev_location, new_call, new_hours, new_location, reason").eq("response", "pending"),
    staff ? Promise.resolve({ data: [], error: null }) : sb.from("crew_invoices").select("id, number, total, status, created_at, paid_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(4),
    staff ? Promise.resolve({ data: [], error: null }) : sb.from("gig_applications").select("gig_id, status, created_at, gigs(events(name), staffing_requests(position, work_date))").eq("user_id", userId).order("created_at", { ascending: false }).limit(5),
    sb.rpc("pro_my_slug"),
    sb.rpc("quiz_overview"),
  ]);
  const proQ = slugQ.error || !slugQ.data ? null : await sb.rpc("pro_profile", { p_slug: String(slugQ.data), p_as: "self" });
  // A short load (the API's row cap) would drop bookings and undercount: treat it like a failed load, never as "none".
  const offersShort = !offersQ.error && (offersQ.count ?? (offersQ.data ?? []).length) > (offersQ.data ?? []).length;
  const err = { offers: !!offersQ.error || offersShort, changes: !!changesQ.error, invoices: !!invsQ.error, apps: !!appsQ.error, quiz: !!quizQ.error,
    profile: !!slugQ.error || !!proQ?.error };
  const pro = (proQ?.data ?? null) as Pro | null;
  const chg = new Map(((changesQ.data ?? []) as Change[]).map((c) => [c.offer_id, c]));
  // Staff home: only bookings with the employer (a technician may also freelance for other companies).
  const rows = ((offersQ.data ?? []) as unknown as Offer[]).filter((o) => o.staffing_requests && (!staff?.orgId || (o.staffing_requests as { labor_org?: string | null }).labor_org === staff.orgId)).map((o) => {
    const r = o.staffing_requests!; const w = Array.isArray(o.worked_hours) ? o.worked_hours[0] ?? null : o.worked_hours;
    const change = o.change_pending ? chg.get(o.id) ?? null : null;
    const call = effectiveCall(o, r, change);
    const venue = o.events ? [o.events.venue, o.events.city].filter(Boolean).join(", ") : "";
    return { ...o, date: r.work_date, time: call.time, hrs: call.hours, callKnown: call.known, position: r.position, worked: w, change,
      title: o.events?.name ?? "Show no longer shared", place: [call.location, venue].filter(Boolean).join(" · ") };
  }).sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")));
  // Dates follow the platform clock (pilot_today, the platform time zone), like Schedule. Calls are kept for their
  // whole work date, so today's call stays here while it is in progress; there is no time-of-day cut-off.
  const upcoming = upcomingCalls(rows, today);
  const next = upcoming[0] ?? null;
  // Every offer still waiting for an answer, including ones whose date has passed: they stay answerable in Schedule.
  const pending = waitingOffers(rows, today);
  // Booking protection (ships disabled): clashes with the person's own calls, other offers and availability marks.
  const protect = featureOn("booking_protection");
  const availMarks = new Map((pro?.availability?.dates ?? []).map((d) => [d.d, d.kind]));
  const offerNote = (r: (typeof rows)[number]) => {
    const clashes = clashesFor({ key: r.id, title: r.title, date: r.date, time: r.callKnown ? r.time : null, hours: r.callKnown ? r.hrs : null, status: "sent" },
      rows.map((x) => ({ key: x.id, title: x.title, date: x.date, time: x.callKnown ? x.time : null, hours: x.callKnown ? x.hrs : null, status: x.status })), availMarks);
    return (<div className="small" data-testid="offer-protection"><span>Not booked until you confirm. {waitingFor(r.sent_at ?? null, Date.now()) ?? ""}</span>
      {err.profile && <span className="mut" data-testid="avail-error"> Couldn&apos;t check your availability dates.</span>}
      {clashes.length > 0 && <span className="fh-clash" role="status" data-testid="offer-clashes" style={{ display: "block", color: "var(--red)" }}>{clashes.map((c) => clashText(c, fmtDate, fmtTime)).join(" · ")}</span>}</div>);
  };
  const awaiting = rows.filter((r) => r.worked?.status === "submitted");
  const invoices = (invsQ.data ?? []) as Inv[];
  const applications = (appsQ.data ?? []) as unknown as App[];
  const shows = events.filter((e) => e.end_date >= today).slice(0, 4);
  const quizRows = ((quizQ.data ?? []) as QuizRow[]).filter((q) => !q.evaluated_at);
  const mine = new Set((pro?.positions ?? []).map((p) => p.position_id));
  const toVerify = (mine.size ? quizRows.filter((q) => mine.has(q.position_id)) : quizRows).slice(0, 3);

  // compact month calendar
  const start = new Date(`${today}T12:00:00`); const m0 = new Date(start.getFullYear(), start.getMonth(), 1);
  const days = new Date(m0.getFullYear(), m0.getMonth() + 1, 0).getDate();
  const booked = new Set(rows.filter((r) => r.status === "confirmed").map((r) => r.date));
  const offered = new Set(pending.map((r) => r.date));
  const marks = new Map((pro?.availability?.dates ?? []).map((d) => [d.d, d.kind]));
  const cells: (string | null)[] = [...Array.from({ length: m0.getDay() }, () => null), ...Array.from({ length: days }, (_, i) => iso(new Date(m0.getFullYear(), m0.getMonth(), i + 1)))];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
  const dayState = (d: string) => booked.has(d) ? ["fh-booked", "confirmed call"] : offered.has(d) ? ["fh-offer", "offer waiting"] : marks.get(d) ? [`fh-${marks.get(d)!}`, marks.get(d)!] : ["", ""];
  const comp = pro?.completion;
  const monthName = m0.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  // Date tile for the next call (decorative; the full date is in the text next to it).
  const tile = (d: string) => { const x = new Date(`${d}T12:00:00`); return {
    dow: x.toLocaleDateString("en-US", { weekday: "short" }), day: x.getDate(), mon: x.toLocaleDateString("en-US", { month: "short" }) }; };
  // At-a-glance strip: same numbers as the sections below, each linking where the work is done. "—" when the data failed to load.
  const glance: { k: string; label: string; value: string; href: string; hot: boolean; testid: string }[] = [
    { k: "next", label: next?.date === today ? "Today's call" : "Next call", value: err.offers ? "—" : next ? (next.date === today ? "Today" : `${tile(next.date).mon} ${tile(next.date).day}`) : "None", href: next ? `/events/${next.event_id}` : "/schedule?v=agenda", hot: false, testid: "glance-next" },
    { k: "offers", label: "Offers waiting", value: err.offers ? "—" : String(pending.length), href: "/schedule?v=agenda", hot: !err.offers && pending.length > 0, testid: "glance-offers" },
    { k: "todo", label: "Action required", value: todoError ? "—" : String(todo.length), href: "/notifications", hot: !todoError && todo.length > 0, testid: "glance-todo" },
    { k: "unread", label: "Unread notices", value: unread == null ? "—" : String(unread), href: "/notifications", hot: false, testid: "glance-unread" },
  ];

  // Unknown call (pending change whose details could not be read): never show the unanswered revision as the call.
  // The month calendar is rendered in two places: the side column (desktop, tablet) and right after the booking offers
  // in the main column (phones), so it isn't pushed below every other section. Only one is displayed (CSS display:none
  // removes the other from the accessibility tree).
  const calendar = (where: "side" | "main") => (
        <section className={`box fh-cal-box fh-cal-${where}`} data-testid={where === "side" ? "mini-calendar" : "mini-calendar-mobile"} aria-labelledby={`fh-cal-h-${where}`}>
          <div className="bh"><h2 id={`fh-cal-h-${where}`}>{monthName}</h2><Link className="small fh-more" href="/schedule">Calendar</Link></div>
          {err.offers && (offersShort ? <div className="flash err" role="alert" data-testid="offers-short">Not all of your bookings loaded, so counts are hidden. Open Schedule to see every booking.</div> : <LoadError what="your bookings, so the calendar may be incomplete" />)}
          {err.profile && <div className="flash err fh-err" role="alert" data-testid={`availability-error-${where}`}>Couldn&apos;t load your availability, so available, limited and unavailable days aren&apos;t marked.</div>}
          {todayFallback && <div className="flash fh-err" role="status" data-testid={`clock-fallback-${where}`}>Couldn&apos;t read the platform date; &quot;today&quot; uses the default platform time zone (Chicago).</div>}
          <table className="fh-cal">
            <caption className="fh-sr">{monthName}: confirmed calls, offers and availability</caption>
            <thead><tr>{DOW.map((d) => <th key={d} scope="col" abbr={d}><span aria-hidden="true">{d[0]}</span><span className="fh-sr">{d}</span></th>)}</tr></thead>
            <tbody>{weeks.map((wk, wi) => <tr key={wi}>{wk.map((d, i) => {
              if (!d) return <td key={`b${wi}-${i}`} />;
              const [cls, label] = dayState(d);
              const n = Number(d.slice(8));
              return <td key={d} className={`${cls} ${d === today ? "fh-today" : ""} ${d < today ? "fh-past" : ""}`.trim() || undefined} title={label || undefined}
                aria-current={d === today ? "date" : undefined}>{n}{(label || d === today) && <span className="fh-sr">{d === today ? ", today" : ""}{label ? `, ${label}` : ""}</span>}</td>;
            })}</tr>)}</tbody>
          </table>
          <div className="fh-legend small mut" aria-hidden="true"><span><i className="fh-k fh-booked" />Confirmed</span><span><i className="fh-k fh-offer" />Offer</span><span><i className="fh-k fh-available" />Available</span><span><i className="fh-k fh-limited" />Limited</span><span><i className="fh-k fh-unavailable" />Unavailable</span></div>
          <Link className="btn sm fh-wide" href="/profile?tab=availability">Set availability</Link>
        </section>
  );

  const callLine = (r: (typeof rows)[number]) => r.callKnown
    ? <>{fmtDate(r.date)}{r.time ? ` · call ${fmtTime(r.time)}` : ""}{r.hrs != null ? ` · ${r.hrs} h` : ""}</>
    : <>{fmtDate(r.date)} · call time changed, see Schedule</>;
  // New pay display ships disabled (MAVS_FEATURES: pay_transparency).
  const payOn = featureOn("pay_transparency");
  // Pay shown before accepting and on every booking. No rate on the offer: say so, never $0.
  const payLine = (r: (typeof rows)[number]) => {
    const l = payLabel(r.offer_pay); if (!l) return <span className="mut" data-testid="pay-missing">{payMissing({ kind: "crew" }).text}</span>;
    const est = payEstimate(r.offer_pay, r.callKnown ? r.hrs : null);
    return <span data-testid="pay-line" title={est != null ? ESTIMATE_NOTE : undefined}><b>{l}</b>{est != null ? ` · about ${fmtPay(est)} for this call (estimate)` : ""}</span>;
  };

  return (
    <div className="fh" data-testid={staff ? "staff-home" : "freelancer-home"}>
      {staff && <p className="small mut" style={{ margin: "0 0 10px" }} data-testid="staff-note">Your assignments with {staff.orgName}. Hours go to your company for approval; payroll is handled by {staff.orgName}.</p>}
      <nav className="fh-glance" aria-label="At a glance" data-testid="fh-glance">
        {glance.map((g) => <Link key={g.k} href={g.href} className={`fh-tile${g.hot ? " fh-hot" : ""}`} data-testid={g.testid}>
          <span className="fh-tile-l">{g.label}</span><b className="fh-tile-v">{g.value}</b></Link>)}
      </nav>
      <div className="fh-main">
        <section className="box fh-next" data-testid="next-call" aria-labelledby="fh-next-h">
          <div className="bh"><h2 id="fh-next-h">{next?.date === today ? "Today's call" : "Next call"}</h2><Link className="small fh-more" href="/schedule?v=agenda">Schedule</Link></div>
          {err.offers ? <LoadError what="your bookings" /> : !next ? <div className="empty">No confirmed calls coming up. New booking offers show up here and in Schedule.</div> : <>
            <div className="fh-next-body">
              <div className="fh-date" aria-hidden="true"><span>{tile(next.date).dow}</span><b>{tile(next.date).day}</b><span>{tile(next.date).mon}</span></div>
              <div className="fh-next-info">
                <div className="fh-next-t"><b>{next.title}</b><span className="small mut">{next.position}</span></div>
                <div className="fh-next-when" data-testid="next-call-when">{next.date === today && <span className="chip fh-count fh-count-on" style={{ marginRight: 8 }}>Today</span>}{callLine(next)}</div>
                {next.place && <div className="small mut">{next.place}</div>}
                {payOn && <div className="small">{payLine(next)}</div>}
              </div>
            </div>
            {next.change_pending && <div className="fh-change" data-testid="call-change" role="status"><b>Call change waiting for your answer:</b>{" "}
              {next.change ? <>proposed {next.change.new_call ? fmtTime(next.change.new_call) : "time unchanged"}{next.change.new_hours ? `, ${next.change.new_hours} h` : ""}{next.change.new_location ? `, ${next.change.new_location}` : ""}{next.change.reason ? ` (${next.change.reason})` : ""}. </>
                : err.changes ? <>the details couldn&apos;t be loaded, so your agreed call is not shown. </> : <>details are in Schedule. </>}<Link href="/schedule?v=agenda">Respond</Link></div>}
            <div className="fh-acts" style={{ marginTop: 10 }}><Link className="btn sm pri" href={`/events/${next.event_id}`}>Open show</Link>
              {upcoming.length > 1 && <span className="small mut">+{upcoming.length - 1} more confirmed</span>}</div>
          </>}
        </section>

        <section className="box sec" data-testid="pending-offers" aria-labelledby="fh-offers-h">
          <div className="bh"><h2 id="fh-offers-h">Booking offers</h2>{!err.offers && <span className={`chip fh-count${pending.length ? " fh-count-on" : ""}`}>{pending.length}</span>}<Link className="small fh-more" href="/schedule?v=agenda">Answer in Schedule</Link></div>
          {err.offers ? <LoadError what="your booking offers" /> : pending.length === 0 ? <div className="empty">No offers waiting. <Link href="/gigs">Browse open gigs</Link> or <Link href="/profile?tab=availability">update your availability</Link>.</div> : <div className="list">{pending.slice(0, 4).map((r) => (
            <Link key={r.id} href="/schedule?v=agenda" className="hrow" data-testid="offer-row"><span><b>{r.title}</b><div className="small mut">{r.position} · {callLine(r)}</div>{payOn && <div className="small">{payLine(r)}</div>}{protect && offerNote(r)}</span><Chip s="sent" label={r.date < today ? "Offer · date passed" : "Offer"} /></Link>))}</div>}
          {payOn && !err.offers && pending.some((r) => payEstimate(r.offer_pay, r.callKnown ? r.hrs : null) != null) && <p className="small mut" data-testid="estimate-note" style={{ margin: "6px 0 0" }}>{ESTIMATE_NOTE}</p>}
        </section>

        {calendar("main")}

        <section className="box sec" data-testid="home-actions" aria-labelledby="fh-acts-h">
          <div className="bh"><h2 id="fh-acts-h">Action required</h2>{todo.length > 5 && <Link href="/notifications" className="small fh-more">See all {todo.length}</Link>}</div>
          {todoError ? <LoadError what="your to-do list" /> : todo.length === 0 ? <div className="empty">Nothing waiting on you.</div> : <div className="list">{todo.slice(0, 5).map((a, i) => (
            <Link key={i} href={a.link} className="hrow" data-testid="home-action"><span><b>{a.title}</b><div className="small mut">{a.event_name}{a.due ? ` · ${fmtDate(a.due)}` : ""}</div></span><span className="chip">{a.kind}</span></Link>))}</div>}
        </section>

        <div className="grid g2 sec fh-pair">
          <section className="box" data-testid="hours-awaiting" aria-labelledby="fh-hours-h">
            <div className="bh"><h2 id="fh-hours-h">Hours awaiting approval</h2><Link className="small fh-more" href="/schedule?v=agenda">Hours</Link></div>
            {err.offers ? <LoadError what="your hours" /> : awaiting.length === 0 ? <div className="empty">No submitted hours waiting.</div> : <div className="list">{awaiting.slice(0, 4).map((r) => (
              <div key={r.id} className="hrow"><span><b>{r.title}</b><div className="small mut">{fmtDate(r.date)} · {r.worked!.hours} h submitted</div></span><Chip s="sent" label="Waiting" /></div>))}</div>}
          </section>
          {!staff && <section className="box" data-testid="invoice-status" aria-labelledby="fh-inv-h">
            <div className="bh"><h2 id="fh-inv-h">Invoices</h2><Link className="small fh-more" href="/invoices">All invoices</Link></div>
            {err.invoices ? <LoadError what="your invoices" /> : invoices.length === 0 ? <div className="empty">No invoices yet.</div> : <div className="list">{invoices.map((v) => (
              <Link key={v.id} href="/invoices" className="hrow"><span><b>{v.number}</b><div className="small mut">{fmtDate(v.created_at.slice(0, 10))}{v.paid_at ? ` · paid ${fmtDate(v.paid_at.slice(0, 10))}` : ""}</div></span>
                <span className="fh-acts"><b>{money(v.total)}</b><Chip s={v.status === "paid" ? "approved" : v.status} label={v.status} /></span></Link>))}</div>}
            <p className="small mut" style={{ margin: "8px 0 0" }}>Pilot: invoices are recorded in the app only. Nothing is emailed or paid out.</p>
          </section>}
        </div>

        {!staff && <section className="box sec" data-testid="gig-applications" aria-labelledby="fh-gigs-h">
          <div className="bh"><h2 id="fh-gigs-h">Gig applications</h2><Link className="small fh-more" href="/gigs">Find gigs</Link></div>
          {err.apps ? <LoadError what="your gig applications" /> : applications.length === 0 ? <div className="empty">You haven&apos;t applied to any gigs. <Link href="/gigs">Browse open gigs</Link>.</div> : <div className="list">{applications.map((a) => {
            const [label, chip] = APP[a.status] ?? [a.status, "draft"];
            return <Link key={a.gig_id} href={a.status === "selected" ? "/schedule?v=agenda" : "/gigs"} className="hrow"><span><b>{a.gigs?.events?.name ?? "Gig no longer listed"}</b>
              <div className="small mut">{[a.gigs?.staffing_requests?.position, a.gigs?.staffing_requests?.work_date && fmtDate(a.gigs.staffing_requests.work_date)].filter(Boolean).join(" · ")}</div></span>
              <Chip s={chip} label={label} /></Link>;
          })}</div>}
        </section>}

        <section className="sec" data-testid="upcoming-shows" aria-labelledby="fh-shows-h">
          <div className="bh"><h2 id="fh-shows-h">Upcoming shows</h2><Link className="small fh-more" href="/#upcoming-shows">All shows</Link></div>
          {eventsError ? <LoadError what="your shows" /> : shows.length === 0 ? <div className="empty">No upcoming shows are shared with you.</div> : <div className="cards">{shows.map((e) => (
            <Link key={e.id} href={`/events/${e.id}`} className="box evcard" data-testid="event-card"><div className="row"><h3>{e.name}</h3><span style={{ marginLeft: "auto" }}><Chip s={e.status} /></span></div>
              <div className="small">{fmtDate(e.start_date)}{e.end_date !== e.start_date ? ` – ${fmtDate(e.end_date)}` : ""}</div>
              <div className="small mut">{[e.venue, e.city].filter(Boolean).join(", ")}</div></Link>))}</div>}
        </section>
      </div>

      <aside className="fh-side" aria-label="Calendar, profile and verification">
        {calendar("side")}

        <section className="box sec" data-testid="profile-progress" aria-labelledby="fh-prof-h">
          <div className="bh"><h2 id="fh-prof-h">Profile</h2><Link className="small fh-more" href="/profile" aria-label="Open your profile">Open</Link></div>
          {err.profile ? <LoadError what="your profile" /> : !comp ? <div className="empty">Profile unavailable.</div> : <>
            <div className="fh-prog"><div className="fh-ring" role="img" aria-label={`Profile ${comp.pct}% complete`} style={{ "--pct": comp.pct } as React.CSSProperties}><b data-testid="home-completion" aria-hidden="true">{comp.pct}%</b></div>
              <ul>{comp.items.filter((x) => !x.done).slice(0, 4).map((x) => <li key={x.key}><Link href={`/profile${["skills", "experience", "portfolio", "availability"].includes(COMPLETION[x.key]?.[1] ?? "") ? `?tab=${COMPLETION[x.key][1]}` : `#${COMPLETION[x.key]?.[1] ?? ""}`}`}>Add {COMPLETION[x.key]?.[0].toLowerCase() ?? x.key}</Link></li>)}
                {comp.items.every((x) => x.done) && <li>Everything filled in.</li>}</ul></div>
            <p className="small mut" style={{ margin: "8px 0 0" }}>Completion isn&apos;t verification.</p>
          </>}
        </section>

        <section className="box sec" data-testid="quiz-links" aria-labelledby="fh-quiz-h">
          <div className="bh"><h2 id="fh-quiz-h">Get verified</h2><Link className="small fh-more" href="/quiz">Quizzes</Link></div>
          {err.quiz ? <LoadError what="your quizzes" /> : toVerify.length === 0 ? <div className="empty">{!err.profile && (pro?.positions ?? []).length === 0 ? <>Add your positions on <Link href="/profile?tab=skills">your profile</Link>.</> : "No quizzes or evaluations to take right now."}</div> :
            <div className="list">{toVerify.map((q) => { const a = quizActions(q); return (
              <div key={q.position_id} className="hrow fh-quiz"><span><b>{q.acronym}</b><div className="small mut">{a.status}{a.retryOn ? ` · retry ${fmtDate(a.retryOn.slice(0, 10))}` : ""}</div></span>
                <span className="fh-acts">{a.take && <Link className="btn sm" href={a.take.href} aria-label={`${a.take.label}: ${q.acronym}`}>{a.take.label}</Link>}
                  {a.evaluate && <Link className="btn sm" href={a.evaluate} aria-label={`Get evaluated: ${q.acronym}`}>Get evaluated</Link>}
                  <Link className="btn sm ghost" href={a.study} aria-label={`Study: ${q.acronym}`}>Study</Link></span></div>); })}</div>}
        </section>
      </aside>
    </div>
  );
}
