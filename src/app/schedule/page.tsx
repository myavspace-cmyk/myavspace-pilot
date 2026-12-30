import { companyStaff } from "@/lib/company-scope";
import Link from "next/link";
import { redirect } from "next/navigation";
import { featureOn } from "@/lib/flags";
import { clashesFor, clashText, waitingFor } from "@/lib/booking-protection";
import Shell, { Chip, fmtDate, fmtTime, money } from "@/app/Shell";
import { payLabel, payTotal, payMissing, ESTIMATE_NOTE, type Pay } from "@/lib/pay";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { platformToday, showFreelancerHome } from "@/lib/freelancer-home";
import "@/app/fx.css";
import { respondCallChange, respondOffer, submitHours } from "@/app/calendar/actions";
import ShiftDetails from "./ShiftDetails";

type View = "year" | "month" | "week" | "agenda";
type Entry = {
  key: string; date: string; time?: string; hours?: number; title: string; sub: string; status: string;
  href: string; offerId?: string; sentAt?: string | null; pay?: Pay; venue?: string; position?: string; location?: string | null;
  change?: { prev_call: string | null; prev_hours: number | null; prev_location: string | null; new_call: string; new_hours: number; new_location: string | null; reason: string | null } | null;
  worked?: { time_in: string; time_out: string; break_min: number; hours: number; status: string; review_note: string | null } | null;
  att?: { time_in: string | null; time_out: string | null; in_source: string | null; out_source: string | null } | null;
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parse = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const weekStart = (d: Date) => addDays(d, -d.getDay());
const COLORS = ["#2f5bea", "#0f7d53", "#a44b06", "#7a3fd1", "#0e7490", "#c4221e"];
const colorOf = (k: string) => COLORS[[...k].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const dayShort = (s: string) => parse(s).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export default async function Schedule({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const sb = s.supabase;
  const org = s.memberships[0]?.orgs;
  const techCheck = s.isFreelancer && org && (org.kind === "production" || org.kind === "labor")
    ? await sb.rpc("is_inhouse_tech", { p_org: s.memberships[0].org_id }) : null;
  const isFree = s.isFreelancer && (!org || (!techCheck?.error && techCheck?.data === true));
  const canCrew = org?.kind === "production" || org?.kind === "labor";
  const crewMode = canCrew && (sp.mode === "crew" || (!sp.mode && org?.kind === "labor"));
  if (!isFree && !crewMode) {
    const month = sp.d?.match(/^(\d{4}-(?:0[1-9]|1[0-2]))-\d{2}$/)?.[1];
    redirect(month ? `/?month=${month}#dashboard-calendar` : sp.v === "agenda" ? "/#upcoming-shows" : "/#dashboard-calendar");
  }
  const mode: "crew" | "me" = isFree ? "me" : "crew";
  const title = mode === "me" ? "My Schedule" : "Crew Schedule";
  // Platform clock (pilot_today, the platform time zone), the same "today" as Home and the show pages; falls back to the
  // platform default zone and says so, never the server's UTC date.
  const clock = platformToday(await sb.rpc("pilot_today"));
  const today = clock.today;
  const fx = showFreelancerHome(s);
  let loadErr = { offers: false, changes: false, events: false, rosters: 0 };

  let entries: Entry[] = [];
  const teams = new Map<string, string>();
  if (mode === "me") {
    const { data, error: offersError } = await sb.from("offers")
      .select("id, status, event_id, sent_at, call_time, hours, location, change_pending, offer_pay(pay_rate, pay_unit), staffing_requests(position, work_date, call_time, hours), events(name, venue, city), worked_hours(time_in, time_out, break_min, hours, status, review_note), attendance(time_in, time_out, in_source, out_source)")
      .eq("freelancer_id", s.user.id);
    const offersCount = (await sb.from("offers").select("id", { count: "exact", head: true }).eq("freelancer_id", s.user.id)).count;
    const { data: changes, error: changesError } = await sb.from("call_changes").select("offer_id, prev_call, prev_hours, prev_location, new_call, new_hours, new_location, reason").eq("response", "pending");
    const chg = new Map((changes ?? []).map((c) => [c.offer_id, c]));
    // A short load (row cap) is treated as a failed load: never present a partial list as complete.
    loadErr = { ...loadErr, offers: !!offersError || (offersCount ?? 0) > (data ?? []).length, changes: !!changesError };
    type W = { time_in: string; time_out: string; break_min: number; hours: number; status: string; review_note: string | null };
    type Row = { id: string; status: string; event_id: string; sent_at: string | null; call_time: string | null; hours: number | null; location: string | null; change_pending: boolean; offer_pay: Pay; worked_hours: W | W[] | null; attendance: Entry["att"] | Entry["att"][];
      staffing_requests: { position: string; work_date: string; call_time: string | null; hours: number } | null; events: { name: string; venue: string; city: string } | null };
    entries = ((data ?? []) as unknown as Row[]).filter((r) => r.staffing_requests).map((r) => ({
      key: r.id, date: r.staffing_requests!.work_date, time: r.call_time ?? r.staffing_requests!.call_time ?? undefined, hours: Number(r.hours ?? r.staffing_requests!.hours),
      location: r.location, change: r.change_pending ? (chg.get(r.id) as Entry["change"]) ?? null : null,
      worked: Array.isArray(r.worked_hours) ? r.worked_hours[0] ?? null : r.worked_hours,
      att: Array.isArray(r.attendance) ? r.attendance[0] ?? null : r.attendance ?? null,
      title: r.events?.name ?? "Show no longer shared", sub: r.staffing_requests!.position, position: r.staffing_requests!.position,
      venue: r.events ? [r.events.venue, r.events.city].filter(Boolean).join(", ") : "", status: r.change_pending && r.status === "confirmed" ? "change" : r.status,
      href: r.events ? `/events/${r.event_id}` : "#", offerId: r.id, sentAt: r.sent_at, pay: r.offer_pay,
    }));
  } else {
    const { data: evs, error: evErr, count: evCount } = await sb.from("events").select("id, name, venue, city, start_date, end_date, status", { count: "exact" }).order("start_date");
    loadErr.events = !!evErr || (evCount ?? 0) > (evs ?? []).length;
    const list = evs ?? [];
    const rosters = await Promise.all(list.map(async (e) => { const q = await sb.rpc("event_roster", { p_event: e.id }); if (q.error) loadErr.rosters++; return { e, r: q.data ?? [] }; }));
    for (const { e, r } of rosters) {
      for (const x of r as { offer_id: string; position: string; work_date: string; call_time: string | null; hours: number; crew_name: string; status: string; team_org: string | null; team: string | null }[]) {
        if (x.status === "declined") continue;
        if (x.team_org && x.team) teams.set(x.team_org === org?.id ? "inhouse" : x.team_org, x.team);
        // A labor company's crew schedule shows its own crew only; production sees every team, labelled.
        if (org?.kind === "labor" && x.team_org !== org.id) continue;
        if (org?.kind === "production" && sp.team && (sp.team === "inhouse" ? x.team_org !== org.id : x.team_org !== sp.team)) continue;
        entries.push({ key: x.offer_id, date: x.work_date, time: x.call_time ?? undefined, hours: Number(x.hours), title: x.crew_name ?? "Crew member",
          sub: org?.kind === "production" && x.team ? `${x.position} · ${x.team} · ${e.name}` : `${x.position} · ${e.name}`, status: x.status, href: `/events/${e.id}` });
      }
    }
  }
  entries.sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")));
  // Booking protection (ships disabled): the person's own availability marks; a failed read is said, never ignored.
  const protect = mode === "me" && featureOn("booking_protection");
  const availQ = protect ? await sb.from("profile_availability").select("on_date, kind").eq("user_id", s.user.id) : null;
  const avail = new Map(((availQ?.data ?? []) as { on_date: string; kind: string }[]).map((a) => [a.on_date, a.kind]));
  const availErr = !!availQ?.error;
  const nowMs = Date.now();

  const v: View = (["year", "month", "week", "agenda"] as View[]).includes(sp.v as View) ? (sp.v as View) : isFree ? "agenda" : "month";
  let sel = sp.d && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? sp.d : today;
  if (!sp.d && !entries.some((e) => e.date.slice(0, 7) === today.slice(0, 7))) {
    const next = entries.find((e) => e.date >= today); if (next) sel = next.date;
  }
  const selD = parse(sel);
  const step = (n: number) => {
    const d = v === "year" ? new Date(selD.getFullYear() + n, 0, 1) : v === "month" ? new Date(selD.getFullYear(), selD.getMonth() + n, 1) : addDays(selD, 7 * n);
    return iso(d);
  };
  const q = (o: Record<string, string>) => `/schedule?${new URLSearchParams({ ...(sp.mode ? { mode: sp.mode } : {}), v, d: sel, ...o })}`;
  const byDay = new Map<string, Entry[]>();
  entries.forEach((e) => { if (!byDay.has(e.date)) byDay.set(e.date, []); byDay.get(e.date)!.push(e); });

  const label = v === "year" ? String(selD.getFullYear())
    : v === "month" ? selD.toLocaleDateString("en-US", { month: "long", year: "numeric" })
    : v === "week" ? `Week of ${dayShort(iso(weekStart(selD)))}` : "Upcoming";

  // Freelancer week summary, like the demo
  const wk0 = iso(weekStart(selD)), wk6 = iso(addDays(weekStart(selD), 6));
  const we = entries.filter((e) => e.date >= wk0 && e.date <= wk6 && e.status !== "declined");
  const cf = we.filter((e) => e.status === "confirmed");
  const hrs = cf.reduce((a, e) => a + (e.hours ?? 0), 0);
  // A call with no rate is counted as unknown, never as $0.
  const { total: earn, unknown: earnUnknown } = payTotal(cf.map((e) => ({ pay: e.pay, hours: e.hours })));
  const pending = entries.filter((e) => (e.status === "sent" || e.status === "change") && e.date >= today);

  const EntryPill = ({ e }: { e: Entry }) => (
    <Link href={e.href} className="pc-nm" style={{ ["--c" as string]: e.status === "sent" ? "var(--amber)" : colorOf(e.title) }} title={`${e.title} · ${e.sub}`}>
      {e.time ? `${fmtTime(e.time)} ` : ""}{e.title}
    </Link>
  );

  let body: React.ReactNode;
  if (v === "year") {
    body = (
      <div className="yr">{Array.from({ length: 12 }, (_, m) => {
        const first = new Date(selD.getFullYear(), m, 1); const n = new Date(selD.getFullYear(), m + 1, 0).getDate();
        const cells = [...Array(first.getDay()).fill(null), ...Array.from({ length: n }, (_, i) => i + 1)];
        const count = entries.filter((e) => e.date.slice(0, 7) === iso(first).slice(0, 7)).length;
        return (
          <Link key={m} href={q({ v: "month", d: iso(first) })} className={`ym ${iso(first).slice(0, 7) === today.slice(0, 7) ? "cur" : ""}`} style={{ color: "inherit", textDecoration: "none" }}>
            <div className="row"><b>{first.toLocaleDateString("en-US", { month: "long" })}</b><span className="small mut" style={{ marginLeft: "auto" }}>{count || ""}</span></div>
            <div className="mcal">{cells.map((d, i) => {
              const ds = d ? iso(new Date(selD.getFullYear(), m, d)) : ""; const es = d ? byDay.get(ds) ?? [] : [];
              const st = es.some((e) => e.status === "confirmed" || e.status === "approved" || e.status === "staffing") ? "confirmed" : es.length ? "sent" : "";
              return <span key={i} className={`d ${st}`}>{d ?? ""}</span>;
            })}</div>
          </Link>
        );
      })}</div>
    );
  } else if (v === "month") {
    const first = new Date(selD.getFullYear(), selD.getMonth(), 1);
    const start = weekStart(first);
    const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
    body = (
      <div className="box" style={{ padding: 10 }}>
        <div className="pc-grid pc-head">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d}>{d}</div>)}</div>
        <div className="pc-grid">{cells.map((d) => {
          const ds = iso(d); const es = byDay.get(ds) ?? [];
          return (
            <div key={ds} className={`pc-cell ${d.getMonth() !== first.getMonth() ? "out" : ""} ${ds === today ? "today" : ""}`} data-testid="month-cell">
              <span className="pc-num">{d.getDate()}</span>
              <div className="pc-names">{es.slice(0, 3).map((e) => <EntryPill key={e.key} e={e} />)}{es.length > 3 && <span className="small mut">+{es.length - 3} more</span>}</div>
            </div>
          );
        })}</div>
      </div>
    );
  } else if (v === "week") {
    const days = Array.from({ length: 7 }, (_, i) => iso(addDays(weekStart(selD), i)));
    body = (
      <div className="cards" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))" }}>{days.map((ds) => (
        <div key={ds} className="box" style={{ padding: 12, borderColor: ds === today ? "var(--blue)" : undefined }}>
          <b className="small">{dayShort(ds)}</b>
          <div className="grid" style={{ gap: 6, marginTop: 8 }}>
            {(byDay.get(ds) ?? []).length === 0 ? <span className="small mut">Nothing</span> : (byDay.get(ds) ?? []).map((e) => (
              <Link key={e.key} href={e.href} className="pc-ev" style={{ ["--c" as string]: e.status === "sent" ? "var(--amber)" : colorOf(e.title) }}>
                <div style={{ minWidth: 0 }}><b className="small">{e.time ? fmtTime(e.time) + " · " : ""}{e.title}</b><div className="small mut">{e.sub}</div></div>
              </Link>
            ))}
          </div>
        </div>
      ))}</div>
    );
  } else {
    // Upcoming shifts, open offers, and past shifts that still need worked hours (so the to-do link lands on them).
    const up = entries.filter((e) => e.date >= today || e.status === "sent"
      || (mode === "me" && e.status === "confirmed" && (!e.worked || e.worked.status === "correction")));
    body = loadErr.offers ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load your calls and offers. Refresh the page to try again.</div>
      : loadErr.events ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load your shows. Refresh the page to try again.</div>
      : up.length === 0 ? <div className="empty">Nothing on the schedule yet.</div> : (
      <div className="grid" style={{ gap: 12 }}>{up.map((e) => mode === "me" ? (
        <div key={e.key} className={`box calrow ${e.status}`} data-testid="calendar-item">
          <div className="row">
            <b>{fmtDate(e.date)} · {e.status === "change" && !e.change ? "call time changed" : `call ${fmtTime(e.time!)}`}</b>{e.date < today && <span className="chip amber" style={{ marginLeft: 6 }} data-testid="hours-needed">Hours needed</span>}
            <span style={{ marginLeft: "auto" }}><Chip s={e.status === "change" ? "sent" : e.status} label={e.status === "sent" ? "offer" : e.status === "change" ? "call changed" : e.status} testid="calendar-status" /></span>
          </div>
          <div style={{ marginTop: 4 }}>{e.position} · {e.hours} h · <Link href={e.href}>{e.title}</Link></div>
          {(e.venue || e.location) && <div className="small mut">{[e.location, e.venue].filter(Boolean).join(" · ")}</div>}
          <div className="small" style={{ marginTop: 4 }} data-testid="your-rate">Your rate: {payLabel(e.pay) ? <b>{payLabel(e.pay)}</b> : <span className="mut" data-testid="rate-missing">{payMissing({ kind: "crew" }).text}</span>}</div>
          {["confirmed", "sent"].includes(e.status) && <ShiftDetails call={e.time ? fmtTime(e.time) : null}
            hours={e.hours} rate={payLabel(e.pay)} location={[e.location, e.venue].filter(Boolean).join(" · ") || null} eventHref={e.href} />}
          {e.status === "change" && !e.change && (
            <div className="flash err small" role="alert" style={{ marginTop: 10 }} data-testid="call-change-error">
              The call changed, but its details couldn&apos;t be loaded, so it can&apos;t be answered here yet. Refresh the page to try again.</div>
          )}
          {e.status === "change" && e.change && (
            <div className="box flat" style={{ marginTop: 10, borderColor: "var(--amber)" }} data-testid="call-change">
              <b>The call changed. Can you make it?</b>
              <div className="kv small" style={{ marginTop: 8 }}>
                <span className="mut">You confirmed</span><span style={{ textDecoration: "line-through" }}>{e.change.prev_call ? fmtTime(e.change.prev_call) : "—"}, {e.change.prev_hours} h{e.change.prev_location ? `, ${e.change.prev_location}` : ""}</span>
                <span className="mut">Revised</span><b data-testid="revised-call">{fmtTime(e.change.new_call)}, {e.change.new_hours} h{e.change.new_location ? `, ${e.change.new_location}` : ""}</b>
                {e.change.reason && <><span className="mut">Why</span><span>{e.change.reason}</span></>}
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <form action={respondCallChange}><input type="hidden" name="offer" value={e.offerId} /><input type="hidden" name="ok" value="1" /><button className="btn ok sm" data-testid="can-make">I can make this call</button></form>
                <form action={respondCallChange}><input type="hidden" name="offer" value={e.offerId} /><input type="hidden" name="ok" value="0" /><button className="btn sm danger" data-testid="unavailable">I&apos;m unavailable</button></form>
              </div>
            </div>
          )}
          {e.att?.time_in && (
            <p className="small" style={{ marginTop: 8 }} data-testid="my-checkin">Checked in by your lead: <b>{fmtTime(e.att.time_in)}</b>{e.att.time_out ? <> · out <b>{fmtTime(e.att.time_out)}</b></> : " · not checked out yet"}{(e.att.in_source === "paper" || e.att.out_source === "paper") ? " (paper sign-in sheet)" : (e.att.in_source === "correction" || e.att.out_source === "correction") ? " (corrected)" : ""}</p>
          )}
          {e.status === "confirmed" && (
            e.worked && e.worked.status !== "correction" ? (
              <p className="small" style={{ marginTop: 8 }} data-testid="worked-status">Worked hours: <b>{e.worked.hours} h</b> ({fmtTime(e.worked.time_in)}–{fmtTime(e.worked.time_out)}) · <span className={`chip ${e.worked.status === "approved" ? "green" : "amber"}`}>{e.worked.status === "approved" ? "Approved" : "Waiting for approval"}</span></p>
            ) : (
              <details style={{ marginTop: 8 }} open={e.worked?.status === "correction"}>
                <summary className="small" style={{ cursor: "pointer", color: "var(--blue)" }} data-testid="hours-toggle">{e.worked?.status === "correction" ? "Fix your worked hours" : "Submit worked hours"}</summary>
                {e.worked?.status === "correction" && <p className="flash err small" style={{ margin: "8px 0 0" }}>Correction asked: {e.worked.review_note}</p>}
                <form action={submitHours} className="inl">
                  <input type="hidden" name="offer" value={e.offerId} />
                  <label className="f short">Time in<input name="in" type="time" required defaultValue={e.worked?.time_in?.slice(0, 5) ?? e.time?.slice(0, 5)} data-testid="time-in" /></label>
                  <label className="f short">Time out<input name="out" type="time" required defaultValue={e.worked?.time_out?.slice(0, 5)} data-testid="time-out" /></label>
                  <label className="f short">Break (min)<input name="break" type="number" min="0" max="600" defaultValue={e.worked?.break_min ?? 0} /></label>
                  <label className="f">Note<input name="note" placeholder="Optional" /></label>
                  <button className="btn sm pri" data-testid="submit-hours">Submit hours</button>
                </form>
                <p className="small mut" style={{ marginTop: 6 }}>Pilot: hours can be entered before show day so the flow can be tested.</p>
              </details>
            )
          )}
          {e.status === "sent" && protect && (() => {
            // Booking protection (disabled by default): what this offer would clash with, before answering.
            const clashes = clashesFor({ key: e.key, title: e.title, date: e.date, time: e.time ?? null, hours: e.hours ?? null, status: "sent" },
              entries.map((x) => ({ key: x.key, title: x.title, date: x.date, time: x.time ?? null, hours: x.hours ?? null, status: x.status })), avail);
            return (<div className="small" style={{ marginTop: 8 }} data-testid="offer-protection">
              <div><b>Not booked until you confirm.</b> {waitingFor(e.sentAt ?? null, nowMs) ?? ""}</div>
              {availErr && <div className="mut" data-testid="avail-error">Couldn&apos;t check your availability dates.</div>}
              {clashes.length > 0 && <ul className="flash err small" role="status" data-testid="offer-clashes" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                {clashes.map((c, i) => <li key={i}>{clashText(c, fmtDate, fmtTime)}</li>)}</ul>}
            </div>);
          })()}
          {e.status === "sent" && (
            <div className="row" style={{ marginTop: 10 }}>
              <form action={respondOffer}><input type="hidden" name="offer" value={e.offerId} /><input type="hidden" name="accept" value="1" /><button className="btn ok sm" data-testid="confirm-offer">Confirm booking</button></form>
              <form action={respondOffer}><input type="hidden" name="offer" value={e.offerId} /><input type="hidden" name="accept" value="0" /><button className="btn sm">Decline</button></form>
            </div>
          )}
        </div>
      ) : (
        <Link key={e.key} href={e.href} className="box app-row" style={{ color: "inherit", textDecoration: "none" }}>
          <span className="chip">{dayShort(e.date)}</span>
          <div><b>{e.time ? fmtTime(e.time) + " · " : ""}{e.title}</b><div className="small mut">{e.sub}</div></div>
          <Chip s={e.status} />
        </Link>
      ))}</div>
    );
  }

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/schedule" title={title}>
      <div className={fx ? "fx" : undefined}>
      <div className="head">
        <div><h1>{title}</h1><p className="sub">{mode === "me" ? "Your calls, offers and pay" : "Every crew assignment on your shows"}</p></div>
        {canCrew && mode === "crew" && (
          <div className="acts"><div className="seg">
            <Link className="btn sm ghost" href={`/?month=${sel.slice(0, 7)}#dashboard-calendar`}>Dashboard shows</Link>
            <Link className={`btn sm ${mode === "crew" ? "" : "ghost"}`} href={`/schedule?mode=crew&v=${v}&d=${sel}`}>Crew</Link>
          </div></div>
        )}
      </div>
      <Flash msg={sp.msg} err={sp.err} />
      {clock.fallback && <div className="flash small" role="status" data-testid="clock-fallback">Couldn&apos;t read the platform date; &quot;today&quot; uses the default platform time zone (Chicago).</div>}
      {loadErr.events && v !== "agenda" && <div className="flash err small" role="alert" data-testid="events-error">Couldn&apos;t load your shows, so this calendar is empty. Refresh the page to try again.</div>}
      {loadErr.rosters > 0 && <div className="flash err small" role="alert" data-testid="roster-error">Crew for {loadErr.rosters} show{loadErr.rosters === 1 ? "" : "s"} couldn&apos;t load, so this schedule may be missing calls. Refresh the page to try again.</div>}
      {loadErr.changes && <div className="flash err small" role="alert" data-testid="changes-error">Couldn&apos;t load call change details. Calls marked &quot;call time changed&quot; can&apos;t be answered until you refresh.</div>}
      {mode === "crew" && org?.kind === "production" && (teams.size > 1 || sp.team) && (
        <div className="row sec" data-testid="team-filter">
          <span className="small mut">Team:</span>
          <Link className={`btn sm ${!sp.team ? "" : "ghost"}`} href={q({ mode: "crew" })}>All teams</Link>
          {[...teams].map(([k, n]) => <Link key={k} className={`btn sm ${sp.team === k ? "" : "ghost"}`} href={q({ mode: "crew", team: k })}>{n}</Link>)}
        </div>
      )}
      {mode === "me" && (() => {
        const n = entries.find((e) => (e.status === "confirmed" || e.status === "change") && e.date >= today);
        return n ? (
          <div className={`box sec${fx ? " fx-next" : ""}`} style={fx ? undefined : { background: "var(--side)", color: "var(--sideink)", borderColor: "transparent" }} data-testid="next-call">
            <div className="small" style={{ opacity: .75 }}>{n.date === today ? "Today's call" : "Your next call"}</div>
            <div className="row" style={{ marginTop: 4 }}><h2 style={fx ? undefined : { color: "#fff" }}>{fmtDate(n.date)}{n.status === "change" && !n.change ? " · call time changed" : n.time ? ` · ${fmtTime(n.time)}` : ""}</h2>{n.status === "change" && <span className="chip amber">Call changed, please answer</span>}</div>
            <div style={{ marginTop: 4 }}>{n.position} · {n.title}{n.hours ? ` · ${n.hours} h` : ""}</div>
            {(n.venue || n.location) && <div className="small" style={{ opacity: .75 }}>{[n.location, n.venue].filter(Boolean).join(" · ")}</div>}
            {n.att?.time_in && <div className="small" style={{ marginTop: 4 }}>Checked in {fmtTime(n.att.time_in)}{n.att.time_out ? `, out ${fmtTime(n.att.time_out)}` : ""}</div>}
          </div>
        ) : null;
      })()}
      {mode === "me" && (
        <div className="wsum" aria-label="Week summary">
          <div className="stat"><span>Week of {dayShort(wk0)}</span><b>{loadErr.offers ? "—" : we.length}</b><span>{loadErr.offers ? "couldn't load" : `${we.length === 1 ? "call" : "calls"}${we.length - cf.length ? `, ${we.length - cf.length} pending` : ""}`}</span></div>
          <div className="stat"><span>Hours</span><b>{loadErr.offers ? "—" : Math.round(hrs * 10) / 10}</b><span>confirmed</span></div>
          <div className="stat"><span>Est. pay</span><b data-testid="est-pay">{loadErr.offers || (cf.length > 0 && earnUnknown === cf.length) ? "—" : money(earn).replace(/\.00$/, "")}</b>
            <span data-testid="est-pay-note" title={ESTIMATE_NOTE}>{loadErr.offers ? "couldn't load" : cf.length > 0 && earnUnknown === cf.length ? "no rates on record"
              : earnUnknown ? `confirmed · ${earnUnknown} without a rate` : "confirmed"}</span></div>
        </div>
      )}
      {mode === "me" && <p className="small mut" data-testid="estimate-note" style={{ margin: "4px 0 12px" }}>{ESTIMATE_NOTE}</p>}
      {mode === "me" && pending.length > 0 && v !== "agenda" && (
        <div className="box sec" style={{ borderColor: "var(--amber)" }}>
          <div className="bh"><h2>Offers and call changes waiting on you</h2><span className="chip amber" style={{ marginLeft: "auto" }}>{pending.length}</span></div>
          <Link className="btn sm pri" href={q({ v: "agenda" })}>Review offers</Link>
        </div>
      )}
      <div className="weekbar">
        <h2 style={{ minWidth: "8ch" }}>{label}</h2>
        {v !== "agenda" && <>
          <Link className="btn sm" href={q({ d: step(-1) })}>‹ Previous</Link>
          <Link className="btn sm" href={q({ d: today })}>Today</Link>
          <Link className="btn sm" href={q({ d: step(1) })}>Next ›</Link>
        </>}
        <span style={{ flex: 1 }} />
        <div className="seg vseg">{([["year", "Year"], ["month", "Month"], ["week", "Week"], ["agenda", "Agenda"]] as [View, string][]).map(([k, l]) => (
          <Link key={k} href={q({ v: k })} className={v === k ? "on" : ""} style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", padding: "7px 12px", borderRadius: 6, fontWeight: 600, color: v === k ? "var(--ink)" : "var(--mut)", background: v === k ? "var(--card)" : "none" }}>{l}</Link>
        ))}</div>
      </div>
      <div className="legend">
        <><span><span className="chip green">Confirmed</span></span><span><span className="chip amber">Offer sent</span> waiting for an answer</span></>
      </div>
      {body}
      </div>
    </Shell>
  );
}
