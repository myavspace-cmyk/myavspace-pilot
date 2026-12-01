import Link from "next/link";
import Shell, { Chip, fmtDate, fmtTime, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { respondOffer } from "@/app/calendar/actions";

type View = "year" | "month" | "week" | "agenda";
type Entry = {
  key: string; date: string; time?: string; hours?: number; title: string; sub: string; status: string;
  href: string; offerId?: string; pay?: number; venue?: string; position?: string;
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
  const isFree = s.isFreelancer && !org;
  const canCrew = org?.kind === "production" || org?.kind === "labor";
  const mode: "show" | "crew" | "me" = isFree ? "me" : canCrew && (sp.mode === "crew" || (!sp.mode && org?.kind === "labor")) ? "crew" : "show";
  const title = isFree ? "My Schedule" : mode === "crew" ? "Crew Schedule" : "Show Schedule";
  const today = iso(new Date());

  let entries: Entry[] = [];
  if (mode === "me") {
    const { data } = await sb.from("offers")
      .select("id, status, event_id, offer_pay(pay_rate), staffing_requests(position, work_date, call_time, hours), events(name, venue, city)")
      .eq("freelancer_id", s.user.id);
    type Row = { id: string; status: string; event_id: string; offer_pay: { pay_rate: number } | null;
      staffing_requests: { position: string; work_date: string; call_time: string; hours: number } | null; events: { name: string; venue: string; city: string } | null };
    entries = ((data ?? []) as unknown as Row[]).filter((r) => r.staffing_requests).map((r) => ({
      key: r.id, date: r.staffing_requests!.work_date, time: r.staffing_requests!.call_time, hours: Number(r.staffing_requests!.hours),
      title: r.events?.name ?? "Show no longer shared", sub: r.staffing_requests!.position, position: r.staffing_requests!.position,
      venue: r.events ? [r.events.venue, r.events.city].filter(Boolean).join(", ") : "", status: r.status,
      href: r.events ? `/events/${r.event_id}` : "#", offerId: r.id, pay: Number(r.offer_pay?.pay_rate ?? 0),
    }));
  } else {
    const { data: evs } = await sb.from("events").select("id, name, venue, city, start_date, end_date, status").order("start_date");
    const list = evs ?? [];
    if (mode === "show") {
      for (const e of list) {
        for (let d = parse(e.start_date); iso(d) <= e.end_date; d = addDays(d, 1)) {
          entries.push({ key: `${e.id}-${iso(d)}`, date: iso(d), title: e.name, sub: [e.venue, e.city].filter(Boolean).join(", "), status: e.status, href: `/events/${e.id}` });
        }
      }
    } else {
      const rosters = await Promise.all(list.map(async (e) => ({ e, r: (await sb.rpc("event_roster", { p_event: e.id })).data ?? [] })));
      for (const { e, r } of rosters) {
        for (const x of r as { offer_id: string; position: string; work_date: string; call_time: string; hours: number; crew_name: string; status: string }[]) {
          if (x.status === "declined") continue;
          entries.push({ key: x.offer_id, date: x.work_date, time: x.call_time, hours: Number(x.hours), title: x.crew_name ?? "Crew member", sub: `${x.position} · ${e.name}`, status: x.status, href: `/events/${e.id}` });
        }
      }
    }
  }
  entries.sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")));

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
  const earn = cf.reduce((a, e) => a + (e.hours ?? 0) * (e.pay ?? 0), 0);
  const pending = entries.filter((e) => e.status === "sent" && e.date >= today);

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
    const up = entries.filter((e) => e.date >= today || e.status === "sent");
    body = up.length === 0 ? <div className="empty">Nothing on the schedule yet.</div> : (
      <div className="grid" style={{ gap: 12 }}>{up.map((e) => mode === "me" ? (
        <div key={e.key} className={`box calrow ${e.status}`} data-testid="calendar-item">
          <div className="row">
            <b>{fmtDate(e.date)} · call {fmtTime(e.time!)}</b>
            <span style={{ marginLeft: "auto" }}><Chip s={e.status} label={e.status === "sent" ? "offer" : e.status} testid="calendar-status" /></span>
          </div>
          <div style={{ marginTop: 4 }}>{e.position} · {e.hours} h · <Link href={e.href}>{e.title}</Link></div>
          {e.venue && <div className="small mut">{e.venue}</div>}
          <div className="small" style={{ marginTop: 4 }}>Your rate: <b>{money(e.pay ?? 0)}/h</b></div>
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
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/schedule" title={title}>
      <div className="head">
        <div><h1>{title}</h1><p className="sub">{mode === "me" ? "Your calls, offers and pay" : mode === "crew" ? "Every crew assignment on your shows" : "One entry per show per day"}</p></div>
        {canCrew && (
          <div className="acts"><div className="seg">
            <Link className={`btn sm ${mode === "show" ? "" : "ghost"}`} href={`/schedule?mode=show&v=${v}&d=${sel}`}>Shows</Link>
            <Link className={`btn sm ${mode === "crew" ? "" : "ghost"}`} href={`/schedule?mode=crew&v=${v}&d=${sel}`}>Crew</Link>
          </div></div>
        )}
      </div>
      <Flash msg={sp.msg} err={sp.err} />
      {mode === "me" && (
        <div className="wsum" aria-label="Week summary">
          <div className="stat"><span>Week of {dayShort(wk0)}</span><b>{we.length}</b><span>{we.length === 1 ? "call" : "calls"}{we.length - cf.length ? `, ${we.length - cf.length} pending` : ""}</span></div>
          <div className="stat"><span>Hours</span><b>{Math.round(hrs * 10) / 10}</b><span>confirmed</span></div>
          <div className="stat"><span>Est. pay</span><b>{money(earn).replace(/\.00$/, "")}</b><span>confirmed</span></div>
        </div>
      )}
      {mode === "me" && pending.length > 0 && v !== "agenda" && (
        <div className="box sec" style={{ borderColor: "var(--amber)" }}>
          <div className="bh"><h2>Offers waiting on you</h2><span className="chip amber" style={{ marginLeft: "auto" }}>{pending.length}</span></div>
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
          <Link key={k} href={q({ v: k })} className={v === k ? "on" : ""} style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", padding: "7px 12px", borderRadius: 9, fontWeight: 600, color: v === k ? "var(--ink)" : "var(--mut)", background: v === k ? "var(--card)" : "none" }}>{l}</Link>
        ))}</div>
      </div>
      <div className="legend">
        {mode === "show" ? <span className="small mut">Each show appears once per day it runs. Crew calls are on the Crew tab.</span>
          : <><span><span className="chip green">Confirmed</span></span><span><span className="chip amber">Offer sent</span> waiting for an answer</span></>}
      </div>
      {body}
    </Shell>
  );
}
