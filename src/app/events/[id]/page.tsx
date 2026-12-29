import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import { notFound } from "next/navigation";
import Shell, { Chip, fmtDate, fmtTime, money } from "@/app/Shell";
import { payLabel, payMissing } from "@/lib/pay";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { clientFinanceAccess } from "@/lib/finance-access";
import CheckIn from "./CheckIn";
import { AddOnForm, QueueList } from "./CrewQueue";
import Changes, { changeTotals } from "./Changes";
import PositionRequestForm from "./PositionRequestForm";
import ShowProgress from "./ShowProgress";
import ConsistencyChecks from "./ConsistencyChecks";
import { consistencyChecks } from "@/lib/consistency";
import { wrapVerification } from "@/lib/wrap-check";
import { featureOn } from "@/lib/flags";
import { showProgress, type Role as ProgressRole } from "@/lib/show-progress";
import { ASSIGNMENTS, LEVEL_LABEL } from "@/lib/positions";
import { approveQuote, changeCall, editPosition, postGig, releaseStaffing, reviewHours, sendOffer, splitStaffing, uploadFile } from "./actions";

type Req = { id: string; position: string; work_date: string; call_time: string | null; hours: number; headcount: number; status: string; labor_org: string | null; change_id: string | null;
  returned_by_org: string | null; returned_note: string | null;
  position_id: string | null; min_level: string | null; req_skills: string[]; req_certs: string[]; assignment_type: string | null; room: string | null; extra_responsibilities: string | null;
  av_positions: { overview: string; qualification_required: boolean; qualification_note: string | null } | null };
type Match = { user_id: string; full_name: string; city: string | null; has_position: boolean; is_preferred: boolean; preferred_label: string | null; level: string | null; years: number | null;
  level_ok: boolean; quals_ok: boolean; missing_certs: string[]; missing_skills: string[]; conflict: string | null; same_city: boolean; score: number };
const ASSIGN = Object.fromEntries(ASSIGNMENTS);
type Offer = { id: string; request_id: string; freelancer_id: string; status: string; call_time: string | null; hours: number | null; location: string | null; change_pending: boolean; replaces: string | null; offer_pay: { pay_rate: number } | null };
type Hours = { offer_id: string; time_in: string; time_out: string; break_min: number; hours: number; note: string | null; status: string; review_note: string | null };
const ROLE: Record<string, string> = { planner: "Event planner", production: "Production", labor: "Labor provider", freelancer: "Booked crew" };
type RosterRow = { offer_id: string; position: string; work_date: string; call_time: string | null; hours: number; crew_name: string; status: string; team_org: string | null; team: string | null };

const e0Labor = (ev: unknown) => (ev as { labor: { name: string } | null }).labor?.name ?? null;

export default async function EventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireUser();
  const sb = s.supabase;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: ev } = await sb.from("events")
    .select("id, name, venue, city, start_date, end_date, status, labor_org, production_org, planner_org, planner:planner_org(name), production:production_org(name), labor:labor_org(name)")
    .eq("id", id).maybeSingle();
  if (!ev) notFound();
  const { data: role } = await sb.rpc("event_role", { p_event: id });
  // Who handles crew for each share: an outside labor company, or the production company's own labor coordinators.
  const prodOrg = (ev as unknown as { production_org: string }).production_org;
  const myOrgs = new Set(s.memberships.map((m) => m.org_id));
  const { data: myMem } = role === "production"
    ? await sb.from("memberships").select("role, department").eq("org_id", prodOrg).eq("user_id", s.user.id).maybeSingle()
    : { data: null };
  const isCoord = !!myMem && (myMem.role === "admin" || myMem.department === "labor");
  const crewOrgs = role === "labor" ? s.memberships.filter((m) => m.orgs.kind === "labor").map((m) => m.org_id) : isCoord ? [prodOrg] : [];

  // Client financials (quotes, change-order prices, totals): not for in-house technicians unless authorized. Fails closed.
  const fin = await clientFinanceAccess(sb, id, role, prodOrg);
  const [quotes, reqs, offers, worked, roster, contacts, files, labor, crew, activity, tech] = await Promise.all([
    fin.read ? sb.from("quotes").select("id, title, amount, status, approved_at, number, rev").eq("event_id", id).order("created_at")
      : Promise.resolve({ data: [] as { id: string; title: string; amount: number; status: string; approved_at: string | null; number: string | null; rev: number }[], error: null }),
    sb.from("staffing_requests").select("id, position, work_date, call_time, hours, headcount, status, labor_org, change_id, returned_by_org, returned_note, position_id, min_level, req_skills, req_certs, assignment_type, room, extra_responsibilities, av_positions(overview, qualification_required, qualification_note, av_departments(name))").eq("event_id", id).order("work_date").order("call_time"),
    sb.from("offers").select("id, request_id, freelancer_id, status, call_time, hours, location, change_pending, replaces, offer_pay(pay_rate, pay_unit)").eq("event_id", id),
    role === "production" || role === "labor" ? sb.from("worked_hours").select("offer_id, time_in, time_out, break_min, hours, note, status, review_note").eq("event_id", id) : Promise.resolve({ data: [] as Hours[], error: null }),
    sb.rpc("event_roster", { p_event: id }),
    role === "production" || role === "labor" ? sb.rpc("event_crew_contacts", { p_event: id }) : Promise.resolve({ data: [] as { offer_id: string; phone: string | null }[] }),
    sb.from("event_files").select("id, name, storage_path, created_at, sheet_date, sheet_scope").eq("event_id", id).order("created_at", { ascending: false }),
    role === "production" ? sb.rpc("labor_companies") : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    crewOrgs.length
      ? sb.from("labor_roster").select("user_id").in("labor_org", crewOrgs)
      : Promise.resolve({ data: [] as { user_id: string }[] }),
    sb.from("activity").select("id, action, detail, created_at").eq("event_id", id).order("created_at", { ascending: false }).limit(12),
    role === "production" ? sb.rpc("is_inhouse_tech", { p_org: prodOrg }) : Promise.resolve({ data: false }),
  ]);
  // In-house technicians see only their own booking, like freelancers.
  const isTech = tech.data === true;
  const crewIds = (crew.data ?? []).map((c) => c.user_id);
  const { data: crewProfiles } = crewIds.length
    ? await sb.from("profiles").select("id, full_name").in("id", crewIds).order("full_name")
    : { data: [] as { id: string; full_name: string }[] };
  const names = new Map((crewProfiles ?? []).map((p) => [p.id, p.full_name]));
  type GigRow = { id: string; request_id: string; rate: number; status: string; gig_applications: { status: string }[] };
  const { data: gigRows } = role === "labor" || isCoord
    ? await sb.from("gigs").select("id, request_id, rate, status, gig_applications(status)").eq("event_id", id)
    : { data: [] as GigRow[] };
  const reqList = (reqs.data ?? []) as unknown as Req[];
  const canCrew = (r: Req | undefined) => !!r?.labor_org && ((role === "labor" && myOrgs.has(r.labor_org)) || (isCoord && r.labor_org === prodOrg));
  const laborName = new Map<string, string>(((labor.data ?? []) as { id: string; name: string }[]).map((l) => [l.id, l.name]));
  laborName.set(prodOrg, "In-house team");
  // An outside company sees its own name, not the show's first labor company.
  const myLabor = s.memberships.find((m) => m.orgs.kind === "labor" && reqList.some((r) => r.labor_org === m.org_id))?.orgs.name ?? e0Labor(ev);
  const handledBy = [...new Set(reqList.map((r) => r.labor_org).filter((x): x is string => !!x))].map((x) => laborName.get(x)).filter(Boolean);
  const [{ data: skillRows }, { data: certRows }, dir] = await Promise.all([
    sb.from("av_skills").select("id, name").order("name"),
    sb.from("av_certifications").select("id, name").order("name"),
    role === "production"
      ? Promise.all([sb.from("av_departments").select("id, name").eq("active", true).order("display_order"),
          sb.from("av_positions").select("id, department_id, acronym, title, overview, aliases, qualification_note").eq("active", true).order("display_order")])
      : Promise.resolve(null),
  ]);
  const skillName = new Map((skillRows ?? []).map((x) => [x.id, x.name]));
  const certName = new Map((certRows ?? []).map((x) => [x.id, x.name]));
  const matches = new Map<string, Match[]>();
  await Promise.all(reqList.filter((r) => r.status === "routed" && canCrew(r)).map(async (r) => {
    const { data } = await sb.rpc("staffing_matches", { p_request: r.id });
    matches.set(r.id, (data ?? []) as Match[]);
  }));
  const gigByReq = new Map(((gigRows ?? []) as GigRow[]).map((g) => [g.request_id, g]));
  const signed = await Promise.all((files.data ?? []).map(async (f) => {
    const { data } = await sb.storage.from("event-files").createSignedUrl(f.storage_path, 120);
    return { ...f, url: data?.signedUrl };
  }));
  const phones = new Map(((contacts.data ?? []) as { offer_id: string; phone: string | null }[]).map((c) => [c.offer_id, c.phone]));
  const showPhones = (role === "production" || role === "labor") && !isTech;
  const rosterRows = (roster.data ?? []) as RosterRow[];
  const multiTeam = new Set(rosterRows.map((x) => x.team_org)).size > 1 || reqList.some((r) => r.labor_org === prodOrg);
  const teamOf = new Map(rosterRows.map((x) => [x.offer_id, x.team]));
  const approved = (quotes.data ?? []).some((q) => q.status === "approved");
  const offerList = (offers.data ?? []) as unknown as Offer[];
  const totals = fin.read ? await changeTotals(sb, id) : { approved: 0, count: 0 };
  const original = (quotes.data ?? []).filter((q) => q.status === "approved").reduce((a, q) => a + Number(q.amount), 0);
  // Gear list card for production office staff (warehouse manager and admins edit on the gear page).
  const { data: seesGear, error: seesGearErr } = role === "production" && !isTech ? await sb.rpc("sees_gear", { p_org: prodOrg }) : { data: false, error: null };
  const [gearSecs, gearLines, gearAvail] = seesGear ? await Promise.all([
    sb.from("gear_sections").select("id, flag").eq("event_id", id),
    sb.from("gear_lines").select("section_id, qty, status, inventory_items(av_departments(name))").eq("event_id", id),
    sb.rpc("gear_availability", { p_event: id }),
  ]) : [null, null, null];
  const gear = seesGear ? {
    sections: (gearSecs?.data ?? []).length,
    empty: (gearSecs?.data ?? []).filter((g) => !(gearLines?.data ?? []).some((l) => l.section_id === g.id)).length,
    flags: (gearSecs?.data ?? []).filter((g) => g.flag).length,
    units: (gearLines?.data ?? []).reduce((t, l) => t + l.qty, 0),
    short: ((gearAvail?.data ?? []) as { short: number }[]).filter((x) => x.short > 0).length,
  } : null;
  const e = ev as unknown as { name: string; venue: string; city: string; start_date: string; end_date: string; status: string; planner: { name: string } | null; production: { name: string } | null; labor: { name: string } | null };
  // Notes from earlier shows at this venue or for this client ("remember for next time").
  const [{ data: todayStr }, { data: remRaw }] = await Promise.all([sb.rpc("pilot_today"), sb.rpc("remember_notes", { p_event: id })]);
  type Rem = { from_event: string; from_name: string; from_date: string; match: string; author_name: string | null; mine: boolean; remember: string | null; improve: string | null };
  // Show progress tracker (read-only): planners, production office staff and labor companies. Invoices and change
  // requests are read only by the roles row-level security already lets read them (planner, production).
  // Audiences for the Connected Event Engine panels; each panel ships disabled behind its own switch (src/lib/flags.ts).
  const engineRole = (role === "planner" || role === "labor" || (role === "production" && !isTech) ? role : null) as ProgressRole | null;
  const progressRole = featureOn("show_progress") ? engineRole : null;
  const seesBilling = progressRole === "planner" || progressRole === "production";
  const [invQ, chgQ] = seesBilling ? await Promise.all([sb.from("invoices").select("status, kind").eq("event_id", id), sb.from("change_requests").select("status").eq("event_id", id)])
    : [null, null];
  const progressError = !!(quotes.error || reqs.error || offers.error || invQ?.error || chgQ?.error || (progressRole !== "planner" && "error" in worked && !!worked.error)
    || !!seesGearErr || !!(gearSecs?.error || gearLines?.error || gearAvail?.error));

  // Planner readiness (ships disabled: planner_readiness; needs the proposed event_readiness() function). Until that function
  // exists the call reports "not found" and the planner keeps the current view; any other failure is an error, never a guess.
  const rdQ = progressRole === "planner" && featureOn("planner_readiness") ? await sb.rpc("event_readiness", { p_event: id }) : null;
  const rdMissing = !!rdQ?.error && ["PGRST202", "42883"].includes(String(rdQ.error.code));
  const rdErr = !!rdQ?.error && !rdMissing;
  const readiness = rdQ && !rdQ.error && rdQ.data ? (() => { const d = rdQ.data as { gear?: string; sections?: number; ready_sections?: number };
    return ["none", "preparing", "ready", "loaded"].includes(String(d.gear)) ? { gear: d.gear as "none" | "preparing" | "ready" | "loaded", sections: Number(d.sections) || 0, readySections: Number(d.ready_sections) || 0 } : null; })() : null;
  const progress = progressRole && !progressError && !rdErr && todayStr ? showProgress({
    role: progressRole, eventId: id, today: String(todayStr), start: e.start_date, end: e.end_date, eventStatus: e.status,
    productionName: e.production?.name ?? "Production", plannerName: e.planner?.name ?? "The planner", laborNames: Object.fromEntries(reqList.filter((r) => r.labor_org && laborName.get(r.labor_org)).map((r) => [r.labor_org as string, String(laborName.get(r.labor_org as string))])),
    quotes: (quotes.data ?? []) as { status: string }[], changes: seesBilling ? (chgQ?.data ?? []) as { status: string }[] : null,
    reqs: reqList.map((r) => ({ id: r.id, status: r.status, headcount: r.headcount, labor_org: r.labor_org })),
    offers: progressRole === "planner" ? [] : offerList.map((o) => ({ request_id: o.request_id, status: o.status, change_pending: !!o.change_pending })),
    hours: progressRole === "planner" ? null : ((worked.data ?? []) as { status: string }[]),
    gear, readiness, invoices: seesBilling ? (invQ?.data ?? []) as { status: string; kind: string }[] : null,
  }) : null;
  // Labor and gear checks (read-only): same audiences as the tracker; gear only with gear access; minimum calls only for
  // the labor company itself (its rates are private to it).
  const checksRole = featureOn("consistency_checks") ? engineRole : null;
  const minQ = checksRole === "labor" ? await sb.from("labor_bill_rates").select("labor_org, position, min_hours").is("removed_at", null) : null;
  type DeptRow = { av_departments?: { name: string } | { name: string }[] | null } | null;
  const deptOf = (x: DeptRow | DeptRow[] | undefined) => { const one = Array.isArray(x) ? x[0] : x; const d = one?.av_departments; return (Array.isArray(d) ? d[0]?.name : d?.name) ?? null; };
  // Wrap verification (production with gear access, after the show) and "Add as task" (ships disabled: check_tasks).
  const wantWrap = !!checksRole && !!seesGear && !!todayStr && e.end_date < String(todayStr);
  const rentQ = wantWrap ? await sb.from("rental_requests").select("id, end_date, rental_request_lines(label, qty), rental_offers(status, orgs(name))").eq("event_id", id).eq("renter_org", prodOrg).in("status", ["booked", "done"]) : null;
  type WR = { id: string; end_date: string; rental_request_lines: { label: string; qty: number }[]; rental_offers: { status: string; orgs: { name: string } | null }[] };
  const wrap = wantWrap && !rentQ?.error ? wrapVerification({ today: String(todayStr), end: e.end_date,
    gear: ((gearLines?.data ?? []) as unknown as { qty: number; status: string }[]),
    rentals: ((rentQ?.data ?? []) as unknown as WR[]).flatMap((r) => { const b = r.rental_offers.find((o) => ["accepted", "delivered", "returned"].includes(o.status));
      return b ? [{ id: r.id, vendor: b.orgs?.name ?? "a rental company", end_date: r.end_date, status: b.status, summary: r.rental_request_lines.slice(0, 3).map((l) => `${l.qty} × ${l.label}`).join(", ") || "rental" }] : []; }) }) : null;
  const taskOrg = !checksRole || !featureOn("check_tasks") ? null
    : role === "planner" ? (s.memberships.find((m) => m.org_id === (e as unknown as { planner_org: string }).planner_org)?.org_id ?? null)
    : role === "labor" ? (reqList.map((r) => r.labor_org).find((o): o is string => !!o && crewOrgs.includes(o)) ?? null) : prodOrg;
  const openTasksQ = taskOrg ? await sb.from("tasks").select("title").eq("event_id", id).eq("org_id", taskOrg).eq("done", false).is("removed_at", null) : null;
  const checksError = progressError || !!minQ?.error || !!rentQ?.error || !!openTasksQ?.error;
  const issues = checksRole && !checksError ? consistencyChecks({ eventId: id, start: e.start_date, end: e.end_date,
    reqs: reqList.map((r) => ({ id: r.id, position: r.position, work_date: r.work_date, hours: Number(r.hours), headcount: r.headcount, status: r.status, labor_org: r.labor_org,
      department: deptOf((r as unknown as { av_positions?: DeptRow }).av_positions) })),
    gear: seesGear ? ((gearLines?.data ?? []) as unknown as { qty: number; inventory_items: { av_departments: unknown } | null }[]).map((l) => ({ qty: l.qty, department: deptOf(l.inventory_items as DeptRow) })) : null,
    minCalls: minQ ? (minQ.data ?? []) as { labor_org: string; position: string; min_hours: number }[] : null,
    wrap,
  }) : [];
  const remember = ((remRaw ?? []) as Rem[]);

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} fx={showFreelancerHome(s)} active="/" title={e.name}>
      <div className="head">
        <div>
          <Link href="/" className="small mut">← Shows</Link>
          <h1 data-testid="event-name" style={{ marginTop: 6 }}>{e.name}</h1>
          <p className="sub">{fmtDate(e.start_date)}{e.end_date !== e.start_date ? ` – ${fmtDate(e.end_date)}` : ""} · {[e.venue, e.city].filter(Boolean).join(", ")}</p>
        </div>
        <div className="acts">{(role === "labor" || (role === "production" && !isTech)) && <Link href={`/events/${id}/day`} className="btn sm pri" data-testid="open-show-day">Show day</Link>}
          {role === "labor" && <Link href={`/events/${id}/bill`} className="btn sm" data-testid="open-bill">Bill for hours</Link>}
          {role && e.end_date < String(todayStr ?? "") && <Link href={`/events/${id}/recap`} className="btn sm" data-testid="open-recap">Recap</Link>}<Chip s={e.status} testid="event-status" /><span className="chip blue">You: {ROLE[role ?? ""] ?? role}</span></div>
      </div>
      {progress && <ShowProgress p={progress} eventStatus={e.status} />}
      {checksRole && <ConsistencyChecks issues={issues} error={checksError} eventId={id} taskOrg={taskOrg} openTasks={((openTasksQ?.data ?? []) as { title: string }[]).map((t) => t.title)} />}
      {progressRole && !progress && <div className="flash err small" role="alert" data-testid="progress-error">Show progress couldn&apos;t load. Refresh the page to try again.</div>}
      <Flash msg={sp.msg} err={sp.err} />
      {remember.length > 0 && e.end_date >= String(todayStr ?? "") && (
        <section className="box sec" data-testid="remember-box">
          <div className="bh"><h2>Remember from last time</h2><span className="small mut">Notes from earlier shows at this venue or for this client</span></div>
          <div className="list">{remember.map((n, i) => (
            <div key={i} className="small" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }} data-testid="remember-note">
              <span className="chip" style={{ marginRight: 6 }}>{n.match}</span><b>{n.from_name}</b> <span className="mut">· {fmtDate(n.from_date)} · {n.mine ? "you" : n.author_name ?? "your team"}</span>
              {n.remember && <div>Remember: {n.remember}</div>}
              {n.improve && <div>Improve: {n.improve}</div>}
            </div>))}</div>
        </section>)}

      <div className="grid g2">
        <div className="grid" style={{ alignContent: "start" }}>
          {fin.read && (
            <section className="box">
              <div className="bh"><h2>Quote</h2></div>
              {quotes.error && <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load the quote. Refresh the page to try again.</div>}
              {(quotes.data ?? []).map((q) => (
                <div key={q.id} className="app-row" data-testid="quote">
                  <span className="chip">Quote</span>
                  <div><b>{q.title}</b><div className="small mut">{q.number ? `${q.number} rev ${q.rev} · ` : ""}{money(q.amount)}</div></div>
                  <div className="row">
                    <Chip s={q.status} testid="quote-status" />
                    {role === "planner" && q.status === "sent" && (
                      <form action={approveQuote}><input type="hidden" name="event" value={id} /><input type="hidden" name="quote" value={q.id} />
                        <button className="btn pri sm" data-testid="approve-quote">Approve quote</button></form>
                    )}
                  </div>
                </div>
              ))}
              {approved && (
                <div className="kv small" style={{ marginTop: 10 }} data-testid="revised-total">
                  <span className="mut">Original quote</span><span>{money(original)}</span>
                  <span className="mut">Approved changes ({totals.count})</span><span>{money(totals.approved)}</span>
                  <span className="mut">Revised total</span><b data-testid="revised-total-amount">{money(original + totals.approved)}</b>
                </div>
              )}
              <p style={{ marginTop: 10 }}><Link href={`/events/${id}/money`} className="btn sm" data-testid="open-money">{role === "production" ? "Build quote & invoices" : "View quote & invoices"}</Link></p>
              <p className="note" style={{ marginTop: 10 }}>Approving records your decision only. No payment is taken in the pilot.</p>
            </section>
          )}
          {gear && (
            <section className="box" data-testid="gear-card">
              <div className="bh"><h2>Gear list</h2></div>
              {gear.sections === 0 ? <p className="small mut" style={{ margin: 0 }}>{approved ? "No gear sections yet." : "Starts when the planner approves the quote."}</p> : (
                <div className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
                  <span className="chip">{gear.sections} section{gear.sections === 1 ? "" : "s"}</span>
                  <span className="chip">{gear.units} unit{gear.units === 1 ? "" : "s"}</span>
                  {gear.empty > 0 && <span className="chip amber">{gear.empty} empty</span>}
                  {gear.flags > 0 && <span className="chip amber">{gear.flags} to review</span>}
                  {gear.short > 0 ? <span className="chip red" data-testid="gear-card-short">{gear.short} short</span> : gear.units > 0 && <span className="chip green">Nothing short</span>}
                </div>)}
              <p style={{ marginTop: 10 }}><Link href={`/events/${id}/gear`} className="btn sm" data-testid="open-gear">Open gear list</Link></p>
            </section>
          )}
          {fin.read && <Changes id={id} sb={sb} role={role === "production" && !fin.write ? "production-readonly" : role ?? ""} approved={approved} startDate={e.start_date} endDate={e.end_date} positions={reqList} />}

          {role !== "freelancer" && (
            <section className="box">
              <div className="bh"><h2>Staffing</h2>{role === "labor" && myLabor && <span className="chip blue" style={{ marginLeft: "auto" }} data-testid="my-labor">{myLabor}</span>}</div>
              {/* A failed positions or offers load never shows an empty or crew-less list: that would invite duplicate positions or offers. */}
              {(reqs.error || offers.error) && <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load staffing. Positions and offers can&apos;t be changed until it loads. Refresh the page to try again.</div>}
              {!reqs.error && !offers.error && reqList.length === 0 && <div className="empty">No positions yet.</div>}
              {!reqs.error && !offers.error && reqList.map((r) => {
                const ro = offerList.filter((o) => o.request_id === r.id);
                return (
                  <div key={r.id} className="req" data-testid="staffing-row">
                    <div className="row">
                      <b data-testid="staffing-position">{r.position}</b>
                      <span className="small mut">{fmtDate(r.work_date)} · call {(r.call_time ? fmtTime(r.call_time) : "TBD")} · {r.hours} h · need {r.headcount}{r.assignment_type ? ` · ${ASSIGN[r.assignment_type]}` : ""}{r.room ? ` · ${r.room}` : ""}</span>
                      <span className="row" style={{ marginLeft: "auto", gap: 4 }}>
                        {role === "production" && r.labor_org && <span className={`chip${r.labor_org === prodOrg ? " green" : " blue"}`} data-testid="staffing-handler">{laborName.get(r.labor_org) ?? "Labor company"}</span>}
                        <Chip s={r.status} testid="staffing-status" /></span>
                    </div>
                    {r.status !== "draft" && (role === "production" || canCrew(r)) && (() => {
                      const booked = ro.filter((o) => o.status === "confirmed").length, out = ro.filter((o) => o.status === "sent").length;
                      return <p className="small mut" style={{ margin: "2px 0 0" }} data-testid="staffing-progress">{booked} of {r.headcount} booked{out ? ` · ${out} offer${out === 1 ? "" : "s"} waiting` : ""}</p>;
                    })()}
                    {r.position_id && (
                      <details className="small req-detail" data-testid="staffing-reqs">
                        <summary>Responsibilities and requirements{r.av_positions?.qualification_required ? " · verified certification required" : ""}</summary>
                        {r.av_positions && <p style={{ margin: "6px 0" }} data-testid="staffing-overview">{r.av_positions.overview}</p>}
                        {r.extra_responsibilities && <p style={{ margin: "6px 0" }} data-testid="staffing-extra"><b>For this assignment:</b> {r.extra_responsibilities}</p>}
                        <ul className="req-list">
                          {r.min_level && <li>Minimum level: {LEVEL_LABEL[r.min_level]}</li>}
                          {r.req_skills.length > 0 && <li data-testid="staffing-skills">Specializations: {r.req_skills.map((x) => skillName.get(x)).filter(Boolean).join(", ")}</li>}
                          {r.req_certs.length > 0 && <li data-testid="staffing-certs">Certifications: {r.req_certs.map((x) => certName.get(x)).filter(Boolean).join(", ")}</li>}
                          {r.av_positions?.qualification_note && <li data-testid="staffing-qual">{r.av_positions.qualification_note} Only verified certifications count.</li>}
                        </ul>
                      </details>
                    )}
                    {role === "production" && !isTech && r.status === "draft" && ro.length === 0 && (
                      <details className="small edit-pos" data-testid="edit-position">
                        <summary className="btn sm ghost" data-testid="edit-position-toggle">Edit</summary>
                        <form action={editPosition} className="inl" style={{ marginTop: 8 }} data-testid="edit-position-form">
                          <input type="hidden" name="event" value={id} /><input type="hidden" name="request" value={r.id} />
                          <label className="f">Date<input name="date" type="date" required min={e.start_date} max={e.end_date} defaultValue={r.work_date} data-testid="ep-date" /></label>
                          <label className="f short">Call<input name="call" type="time" required defaultValue={r.call_time?.slice(0, 5)} data-testid="ep-call" /></label>
                          <label className="f short">Hours<input name="hours" type="number" min="0.5" max="24" step="0.5" required defaultValue={r.hours} data-testid="ep-hours" /></label>
                          <label className="f short">Need<input name="headcount" type="number" min="1" max="50" required defaultValue={r.headcount} data-testid="ep-need" /></label>
                          <label className="f">Assignment
                            <select name="assignment_type" defaultValue={r.assignment_type ?? ""} data-testid="ep-type">
                              <option value="">Not set</option>
                              {ASSIGNMENTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                            </select></label>
                          <label className="f">Room<input name="room" maxLength={120} defaultValue={r.room ?? ""} data-testid="ep-room" /></label>
                          {r.position_id && <label className="f full">For this assignment<textarea name="extra" rows={2} maxLength={1000} defaultValue={r.extra_responsibilities ?? ""} data-testid="ep-extra" /></label>}
                          <button className="btn pri sm" data-testid="ep-save">Save changes</button>
                        </form>
                      </details>
                    )}
                    {role === "production" && r.status === "draft" && r.returned_by_org && (
                      <p className="flash err small" style={{ margin: "8px 0 0" }} data-testid="handed-back">{r.returned_by_org === prodOrg ? "Your in-house team handed this back" : `Handed back by ${laborName.get(r.returned_by_org) ?? "the labor company"}`}{r.returned_note ? `: ${r.returned_note.replace(/[.!?]?$/, ".")}` : "."} Send {r.headcount === 1 ? "this spot" : "these spots"} to another team.</p>
                    )}
                    {role === "production" && r.status === "draft" && (isCoord ? (
                      <form action={splitStaffing} className="inl" data-testid="split-form">
                        <input type="hidden" name="event" value={id} /><input type="hidden" name="request" value={r.id} />
                        <label className="f short">How many<input name="count" type="number" min="1" max={r.headcount} step="1" required defaultValue={r.headcount} data-testid="split-count" /></label>
                        <label className="f">Send to
                          <select name="labor" required data-testid="labor-select">
                            <option value={prodOrg}>In-house team</option>
                            {((labor.data ?? []) as { id: string; name: string }[]).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                          </select></label>
                        <button className="btn pri" disabled={!approved} data-testid="route-staffing">Send</button>
                        {!approved && <span className="small mut">Waiting for the planner to approve the quote.</span>}
                        {approved && r.headcount > 1 && <span className="small mut" style={{ flexBasis: "100%" }}>Send some to your in-house team and the rest to an outside company. Anything you don&apos;t send stays here.</span>}
                      </form>
                    ) : (
                      <p className="small mut" style={{ margin: "8px 0 0" }} data-testid="coordinator-only">Your labor coordinators send this position to the in-house team or an outside labor company.</p>
                    ))}
{(role === "labor" || role === "production") && ro.some((o) => o.status === "unavailable") && r.status === "routed" && (
  <p className="flash err small" style={{ margin: "8px 0 0" }} data-testid="needs-replacement">{ro.filter((o) => o.status === "unavailable").map((o) => names.get(o.freelancer_id) ?? "A tech").join(", ")} can&apos;t make the revised call. This spot is open until a replacement confirms.</p>
)}
{canCrew(r) && ro.length > 0 && (
  <div className="list" style={{ marginTop: 6 }}>{ro.map((o) => (
    <div key={o.id} data-testid="offer-row">
      <div className="hrow"><span>{names.get(o.freelancer_id) ?? "Crew member"}{o.replaces ? " (replacement)" : ""}{o.call_time ? <span className="small mut"> · call {fmtTime(o.call_time)}, {o.hours} h{o.location ? `, ${o.location}` : ""}</span> : null}</span>
        <span className="row">{payLabel(o.offer_pay) ? <b data-testid="crew-pay">{payLabel(o.offer_pay)}</b> : <span className="mut" data-testid="crew-pay-hidden" data-reason={payMissing({ kind: "company", inHouse: r.labor_org === prodOrg || role === "labor", coordinator: role === "labor" || isCoord, sentBy: r.labor_org ? laborName.get(r.labor_org) : null }).reason}>{payMissing({ kind: "company", inHouse: r.labor_org === prodOrg || role === "labor", coordinator: role === "labor" || isCoord, sentBy: r.labor_org ? laborName.get(r.labor_org) : null }).text}</span>}<Chip s={o.change_pending ? "sent" : o.status} label={o.change_pending ? "change pending" : o.status} /></span></div>
      {o.status === "confirmed" && (
        <details className="small" style={{ margin: "2px 0 8px" }}>
          <summary style={{ cursor: "pointer", color: "var(--blue)" }} data-testid="change-call-toggle">Change call</summary>
          <form action={changeCall} className="inl">
            <input type="hidden" name="event" value={id} /><input type="hidden" name="offer" value={o.id} />
            <label className="f short">New call<input name="call" type="time" required defaultValue={(o.call_time ?? r.call_time ?? "").slice(0, 5)} data-testid="new-call" /></label>
            <label className="f short">Hours<input name="hours" type="number" min="1" max="24" step="0.5" required defaultValue={o.hours ?? r.hours} /></label>
            <label className="f">Room or location<input name="location" defaultValue={o.location ?? ""} placeholder="e.g. Ballroom B" /></label>
            <label className="f" style={{ flexBasis: "100%" }}>Reason<input name="reason" placeholder="e.g. Client moved doors earlier" /></label>
            <button className="btn sm pri" data-testid="send-change">Send call change</button>
          </form>
        </details>
      )}
    </div>
  ))}</div>
)}
                    {canCrew(r) && r.status === "routed" && r.position_id && (matches.get(r.id) ?? []).length > 0 && (
                      <details className="small matches" data-testid="matches">
                        <summary>Suggested crew ({(matches.get(r.id) ?? []).filter((x) => x.has_position).length} qualified for this position)</summary>
                        <p className="mut" style={{ margin: "4px 0 6px" }}>Ranked by position, availability, verified certifications, level, specializations, preferred position and location. Suggestions only: nothing is booked until you send an offer and the technician accepts. Levels, years and skills are self-reported.</p>
                        <div className="list">{(matches.get(r.id) ?? []).slice(0, 8).map((x) => (
                          <div key={x.user_id} className="hrow" data-testid="match-row" data-name={x.full_name}>
                            <span><b>{x.full_name}</b> <span className="mut">{[x.preferred_label, x.city].filter(Boolean).join(" · ")}</span></span>
                            <span className="row" style={{ gap: 4, flexWrap: "wrap" }}>
                              {x.has_position ? <span className="chip green" data-testid="match-flag">{x.is_preferred ? "Preferred position" : "Qualified position"}{x.level ? ` · ${LEVEL_LABEL[x.level]}` : ""}</span> : <span className="chip" data-testid="match-flag">Position not listed</span>}
                              {x.conflict && <span className="chip red" data-testid="match-flag">Conflict: {x.conflict}</span>}
                              {!x.quals_ok && <span className="chip red" data-testid="match-flag">Needs verified certification{x.missing_certs.length ? `: ${x.missing_certs.join(", ")}` : ""}</span>}
                              {!x.level_ok && <span className="chip amber" data-testid="match-flag">Below minimum level</span>}
                              {x.missing_skills.length > 0 && <span className="chip amber" data-testid="match-flag">Missing: {x.missing_skills.join(", ")}</span>}
                            </span>
                          </div>
                        ))}</div>
                      </details>
                    )}
                    {canCrew(r) && r.status === "routed" && (
                      <form action={sendOffer} className="inl">
                        <input type="hidden" name="event" value={id} /><input type="hidden" name="request" value={r.id} />
                        <label className="f">Crew member
                          <select name="freelancer" required data-testid="freelancer-select">
                            {(() => {
                              const ms = matches.get(r.id) ?? [];
                              if (!r.position_id || !ms.length) return (crewProfiles ?? []).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>);
                              const blocked = (x: Match) => !!r.av_positions?.qualification_required && !x.quals_ok;
                              return ms.map((x) => <option key={x.user_id} value={x.user_id} disabled={blocked(x)}>
                                {x.full_name}{x.has_position ? "" : " (position not listed)"}{x.conflict ? " · conflict" : ""}{blocked(x) ? " · needs verified certification" : ""}</option>);
                            })()}
                          </select></label>
                        <label className="f short">Pay $/h<input name="pay" type="number" min="1" step="0.01" required data-testid="pay-input" defaultValue={ro.find((o) => o.status === "unavailable")?.offer_pay?.pay_rate ?? undefined} /></label>
                        <button className="btn pri" data-testid="send-offer">{ro.some((o) => o.status === "unavailable") ? "Send replacement offer" : "Send booking offer"}</button>
                      </form>
                    )}
                    {canCrew(r) && r.status === "routed" && (() => {
                      const g = gigByReq.get(r.id);
                      if (g && g.status === "open") {
                        const n = g.gig_applications.filter((a) => a.status === "applied").length;
                        return <p className="small" style={{ margin: "6px 0 0" }} data-testid="gig-posted">Posted as a gig at {money(g.rate)}/h · <Link href="/gigs">{n} applicant{n === 1 ? "" : "s"}</Link></p>;
                      }
                      return (
                        <details className="small" style={{ marginTop: 6 }}>
                          <summary style={{ cursor: "pointer", color: "var(--blue)" }} data-testid="post-gig-toggle">Post as an open gig</summary>
                          <form action={postGig} className="inl">
                            <input type="hidden" name="event" value={id} /><input type="hidden" name="request" value={r.id} />
                            <label className="f short">Pay $/h<input name="rate" type="number" min="1" step="0.01" required data-testid="gig-rate" /></label>
                            <label className="f">Notes for applicants<input name="notes" maxLength={600} placeholder="e.g. Must own a laptop with Dante Controller" data-testid="gig-notes" /></label>
                            <button className="btn sm pri" data-testid="post-gig">Post gig</button>
                          </form>
                          <p className="mut" style={{ margin: "4px 0 0" }}>Freelancers on the pilot can apply. The planner and production company never see the rate.</p>
                        </details>
                      );
                    })()}
                    {canCrew(r) && r.status !== "draft" && (() => {
                      const active = ro.filter((o) => o.status === "sent" || o.status === "confirmed").length;
                      const max = r.headcount - active;
                      if (max < 1) return null;
                      const decline = ro.length === 0 && r.labor_org !== prodOrg;
                      return (
                        <details className="small" style={{ marginTop: 6 }}>
                          <summary style={{ cursor: "pointer", color: "var(--blue)" }} data-testid="hand-back-toggle">{decline ? "Can't take this request? Decline it" : `Can't fill ${max === 1 ? "this spot" : "some spots"}? Hand back`}</summary>
                          <form action={releaseStaffing} className="inl">
                            <input type="hidden" name="event" value={id} /><input type="hidden" name="request" value={r.id} />{decline && <input type="hidden" name="decline" value="1" />}
                            <label className="f short">How many<input name="count" type="number" min="1" max={max} step="1" required defaultValue={max} data-testid="hand-back-count" /></label>
                            <label className="f">{decline ? "Reason for production" : "Note for production"}<input name="note" maxLength={500} placeholder="e.g. Our A1s are booked that day" data-testid="hand-back-note" /></label>
                            <button className="btn sm" data-testid="hand-back">{decline ? "Decline request" : "Hand back"}</button>
                          </form>
                          <p className="mut" style={{ margin: "4px 0 0" }}>{r.labor_org === prodOrg ? "The spots go back to unassigned so you can send them to an outside company." : "Production is notified and can send these spots to another team."} People already offered or booked stay.</p>
                        </details>
                      );
                    })()}
                  </div>
                );
              })}
              {role === "production" && !isTech && dir && (
                <PositionRequestForm event={id} start={e.start_date} end={e.end_date}
                  depts={(dir[0].data ?? []) as { id: string; name: string }[]}
                  positions={(dir[1].data ?? []) as { id: string; department_id: string; acronym: string; title: string; overview: string; aliases: string[]; qualification_note: string | null }[]}
                  skills={(skillRows ?? []) as { id: string; name: string }[]} certs={(certRows ?? []) as { id: string; name: string }[]} />
              )}
            </section>
          )}

          <section className="box">
            <div className="bh"><h2>Show roster</h2></div>
            {roster.error ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load the show roster. Refresh the page to try again.</div> : ((roster.data ?? []) as RosterRow[]).length === 0 ? <div className="empty">No crew confirmed yet.</div> : (
              <table className="stack" data-testid="roster"><thead><tr><th>Date</th><th>Call</th><th>Position</th><th>Crew</th>{multiTeam && <th>Team</th>}{showPhones && <th>Phone</th>}<th>Status</th></tr></thead>
                <tbody>{((roster.data ?? []) as RosterRow[]).map((r) => (
                  <tr key={r.offer_id} data-testid="roster-row"><td data-l="Date">{fmtDate(r.work_date)}</td><td data-l="Call">{(r.call_time ? fmtTime(r.call_time) : "TBD")}</td><td data-l="Position">{r.position}</td><td data-l="Crew"><b>{r.crew_name}</b></td>{multiTeam && <td data-l="Team" data-testid="roster-team">{r.team ?? "—"}</td>}{showPhones && <td data-l="Phone" data-testid="roster-phone">{phones.get(r.offer_id) ? <a href={`tel:${phones.get(r.offer_id)}`}>{phones.get(r.offer_id)}</a> : <span className="mut">—</span>}</td>}<td data-l="Status"><Chip s={r.status} /></td></tr>
                ))}</tbody></table>
            )}
          </section>
          {(role === "production" || role === "labor") && !isTech && offerList.some((o) => o.status === "confirmed" && teamOf.has(o.id)) && (
            <section className="box" data-testid="hours-box">
              <div className="bh"><h2>Booked vs worked hours</h2></div>
              {worked.error ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load worked hours. Hours can&apos;t be reviewed until they load. Refresh the page to try again.</div> : <table className="stack"><thead><tr><th>Crew</th><th>Position</th>{multiTeam && <th>Team</th>}<th className="num">Booked</th><th className="num">Worked</th><th>Status</th></tr></thead>
                <tbody>{offerList.filter((o) => o.status === "confirmed" && teamOf.has(o.id)).map((o) => {
                  const rq = reqList.find((x) => x.id === o.request_id);
                  const w = ((worked.data ?? []) as Hours[]).find((x) => x.offer_id === o.id);
                  const nm = names.get(o.freelancer_id) ?? ((roster.data ?? []) as RosterRow[]).find((x) => x.offer_id === o.id)?.crew_name ?? "Crew member";
                  return (
                    <tr key={o.id} data-testid="hours-row">
                      <td data-l="Crew"><b>{nm}</b></td><td data-l="Position">{rq?.position}</td>{multiTeam && <td data-l="Team" data-testid="hours-team">{teamOf.get(o.id) ?? "—"}</td>}
                      <td data-l="Booked" className="num">{o.hours ?? rq?.hours} h</td>
                      <td data-l="Worked" className="num">{w ? `${w.hours} h` : "—"}{w && <div className="small mut">{fmtTime(w.time_in)}–{fmtTime(w.time_out)}{w.break_min ? `, ${w.break_min} min break` : ""}</div>}</td>
                      <td data-l="Status">
                        {w ? <Chip s={w.status === "approved" ? "approved" : w.status === "correction" ? "declined" : "sent"} label={w.status === "submitted" ? "submitted" : w.status === "correction" ? "correction asked" : "approved"} testid="hours-status" /> : <span className="small mut">Not submitted</span>}
                        {canCrew(rq) && w?.status === "submitted" && (
                          <div className="row" style={{ marginTop: 6 }}>
                            <form action={reviewHours}><input type="hidden" name="event" value={id} /><input type="hidden" name="offer" value={o.id} /><input type="hidden" name="approve" value="1" /><button className="btn ok sm" data-testid="approve-hours">Approve</button></form>
                            <details><summary className="small" style={{ cursor: "pointer" }}>Ask for a correction</summary>
                              <form action={reviewHours} className="inl"><input type="hidden" name="event" value={id} /><input type="hidden" name="offer" value={o.id} /><input type="hidden" name="approve" value="0" />
                                <label className="f">What needs fixing<input name="note" required /></label><button className="btn sm">Send</button></form></details>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}</tbody></table>}
              <p className="note" style={{ marginTop: 8 }}>Booked hours come from the confirmed call. Worked hours are what the tech submits after the show.</p>
            </section>
          )}
          <CheckIn id={id} sb={sb} files={signed} canUpload={role === "production" || role === "labor"} />
          {/* Job costing (switch job_costing): crew and the production team log show-site add-ons; queued sends listed once. */}
          {featureOn("job_costing") && (role === "production" || offerList.some((o) => o.freelancer_id === s.user.id && o.status === "confirmed")) && <AddOnForm event={id} />}
          {featureOn("job_costing") && <QueueList />}
        </div>

        <div className="grid" style={{ alignContent: "start" }}>
          <section className="box">
            <div className="bh"><h2>Show details</h2></div>
            <div className="kv">
              <span className="mut">Planner</span><span>{e.planner?.name}</span>
              <span className="mut">Production</span><span>{e.production?.name}</span>
              <span className="mut">Labor</span><span data-testid="labor-teams">{role === "production" ? (handledBy.length ? handledBy.join(", ") : "Not sent yet") : role === "labor" ? myLabor : (e.labor?.name ?? "Not routed yet")}</span>
              <span className="mut">Venue</span><span>{e.venue}</span>
            </div>
          </section>
          <section className="box">
            <div className="bh"><h2>Files</h2></div>
            {files.error ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load files. Refresh the page to try again.</div> : signed.length === 0 ? <div className="empty">No files yet.</div> : (
              <div className="list">{signed.map((f) => <div key={f.id} className="hrow" data-testid="file-row">{f.url ? <a href={f.url} target="_blank" rel="noreferrer">{f.name}</a> : f.name}{f.sheet_date ? <span className="chip">Signed sheet · {fmtDate(f.sheet_date)}</span> : null}</div>)}</div>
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
            {activity.error ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load activity. Refresh the page to try again.</div> : (activity.data ?? []).length === 0 ? <p className="small mut">Nothing yet.</p> : (
              <div className="list">{(activity.data ?? []).map((a) => <div key={a.id} className="hrow small"><span>{a.action.replace(/_/g, " ")}: {a.detail}</span><span className="mut">{new Date(a.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span></div>)}</div>
            )}
          </section>
        </div>
      </div>
    </Shell>
  );
}
