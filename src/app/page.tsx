import { featureOn } from "@/lib/flags";
import Landing from "./landing/Landing";
import type { LandingContent } from "@/lib/landing";
import { createClient } from "@/lib/supabase/server";
import Markdown from "./Markdown";
import AdSlot from "@/app/AdSlot";
import Link from "next/link";
import Shell, { fmtDate } from "./Shell";
import DashboardNotices, { type Notice } from "./DashboardNotices";
import ShowRows from "./ShowRows";
import MiniMonth, { datesInMonth } from "./MiniMonth";
import "./phome.css";
import Flash from "./Flash";
import { requireUser } from "@/lib/session";
import FreelancerHome from "./FreelancerHome";
import { platformToday, showFreelancerHome } from "@/lib/freelancer-home";
import ProductionHome from "./ProductionHome";
import { isProductionMember, type ProdEvent } from "@/lib/production-home";
import CrewDeskHome from "./CrewDeskHome";
import PlannerHome from "./PlannerHome";
import { crewDeskOrg } from "@/lib/labor-home";

export async function generateMetadata() {
  const title = "MyAVSpace | Live event planning, production and staffing in one platform";
  const description = "From the first quote to the final strike: MyAVSpace connects event planners, AV production companies, labor departments, labor providers, freelance technicians and in-house staff on every show. Billing is off.";
  return { title, description, openGraph: { title, description, type: "website", siteName: "MyAVSpace", images: [{ url: "/brand-logo/watermark.png", alt: "MyAVSpace" }] },
    twitter: { card: "summary", title, description } };
}

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  // Signed-out visitors get the public landing page (content from MAVS Admin > Content Management > Landing page).
  const anon = await createClient();
  const { data: { user: visitor } } = await anon.auth.getUser();
  if (!visitor) {
    const { data: landing } = await anon.rpc("landing_public");
    if (landing) return <Landing c={landing as LandingContent} />;
  }
  const sp = await searchParams;
  const s = await requireUser();
  const { data: events, error: eventsReadError, count: eventsCount } = await s.supabase.from("events")
    .select("id, name, venue, city, start_date, end_date, status, production_org, planner_org, planner:planner_org(name), production:production_org(name), labor:labor_org(name)", { count: "exact" })
    .order("start_date");
  // A capped response cannot represent the complete dashboard.
  const eventsError = eventsReadError || (eventsCount != null && eventsCount > (events ?? []).length);
  const [{ count: pending }, { data: acts, error: actsError }, { count: unread, error: unreadError }, { data: notes, error: notesError }] = await Promise.all([
    s.supabase.from("offers").select("id", { count: "exact", head: true }).eq("freelancer_id", s.user.id).eq("status", "sent"),
    s.supabase.rpc("action_items"),
    s.supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", s.user.id).is("read_at", null),
    s.supabase.from("notifications").select("id, title, link, read_at, created_at").eq("user_id", s.user.id).order("created_at", { ascending: false }).limit(5),
  ]);
  type Act = { kind: string; title: string; event_name: string; link: string; due: string | null };
  const todo = (acts ?? []) as Act[];
  // Change approvals page ships disabled; when on, "Review change" items open it (phone-first) instead of the show.
  const approvalsOn = featureOn("change_approvals");
  type Ev = { id: string; name: string; venue: string; city: string; start_date: string; end_date: string; status: string; production_org: string;
    planner: { name: string } | null; production: { name: string } | null; labor: { name: string } | null };
  const list = (events ?? []) as unknown as Ev[];
  // Every team on each show you can see: in-house, outside companies, or (for an outside company) just your own.
  const { data: shares } = list.length
    ? await s.supabase.from("staffing_requests").select("event_id, labor_org").in("event_id", list.map((e) => e.id)).not("labor_org", "is", null)
    : { data: [] as { event_id: string; labor_org: string }[] };
  const shareOrgs = [...new Set((shares ?? []).map((x) => x.labor_org as string))];
  const { data: shareNames } = shareOrgs.length ? await s.supabase.from("orgs").select("id, name").in("id", shareOrgs) : { data: [] as { id: string; name: string }[] };
  const orgName = new Map((shareNames ?? []).map((o) => [o.id, o.name]));
  const teams = (e: Ev) => [...new Set((shares ?? []).filter((x) => x.event_id === e.id).map((x) => x.labor_org === e.production_org ? "In-house team" : orgName.get(x.labor_org) ?? null).filter(Boolean))];
  const first = (s.profile?.full_name ?? "").split(" ")[0];
  // Welcome message written in MAVS Admin > Content Management (shown to the account types it targets).
  const { data: wData } = await s.supabase.rpc("content_live", { p_kinds: ["welcome"] });
  const welcome = ((wData ?? []) as { id: string; title: string; body: string | null; link_url: string | null; link_label: string | null }[]).slice(0, 1);
  const clock = platformToday(await s.supabase.rpc("pilot_today"));
  // Notifications open every dashboard; on phones the month calendar comes first, then notifications (owner, 2026-12-31).
  // Each dashboard places them, because the calendar is its own.
  const notices = <DashboardNotices items={(notes ?? []) as Notice[]} unread={unreadError ? null : unread ?? 0} error={!!notesError} />;
  // Independent freelancers (on a labor roster, no company membership) get the freelancer dashboard; every other role keeps this page.
  if (showFreelancerHome(s)) {
    return (
      <Shell name={s.profile?.full_name ?? s.user.email ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/" title="Dashboard">
        <div className="head fh-head"><div><h1>{first ? `Hi ${first}` : "Welcome"}</h1><p className="sub">{actsError ? "Couldn't load your to-do list" : todo.length ? `${todo.length} thing${todo.length === 1 ? "" : "s"} need${todo.length === 1 ? "s" : ""} you` : "You're all caught up"}</p></div></div>
        <Flash msg={sp.msg} err={sp.err} />
        {welcome.map((w) => <section key={w.id} className="box sec welcome" data-testid="welcome"><h2 style={{ marginTop: 0 }}>{w.title}</h2><Markdown text={w.body} />{w.link_url && <a className="btn sm pri" href={w.link_url}>{w.link_label || "Learn more"}</a>}</section>)}
        <AdSlot placement="dashboard" />
        <FreelancerHome notices={notices} sb={s.supabase} userId={s.user.id} todo={todo} todoError={!!actsError} today={clock.today} todayFallback={clock.fallback} unread={unreadError ? null : unread ?? 0} />
      </Shell>
    );
  }
  // Each role dashboard below ships disabled (staff_home, planner_home, crew_desk_home, production_home); off = the shared page.
  // In-house staff: on their company's own staff roster (isFreelancer is true for them), identified by is_inhouse_tech.
  // They get the freelancer-style dashboard for their own bookings, without invoices and gigs. A failed check keeps the shared home.
  const sm = s.memberships[0];
  if (featureOn("staff_home") && s.isFreelancer && !s.membershipsError && sm && (sm.orgs?.kind === "production" || sm.orgs?.kind === "labor")) {
    const tech = await s.supabase.rpc("is_inhouse_tech", { p_org: sm.org_id });
    if (!tech.error && tech.data === true) {
      return (
        <Shell name={s.profile?.full_name ?? s.user.email ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/" title="Dashboard">
          <div className="head fh-head"><div><h1>{first ? `Hi ${first}` : "Welcome"}</h1><p className="sub">{actsError ? "Couldn't load your to-do list" : todo.length ? `${todo.length} thing${todo.length === 1 ? "" : "s"} need${todo.length === 1 ? "s" : ""} you` : "You're all caught up"}</p></div></div>
          <Flash msg={sp.msg} err={sp.err} />
          {welcome.map((w) => <section key={w.id} className="box sec welcome" data-testid="welcome"><h2 style={{ marginTop: 0 }}>{w.title}</h2><Markdown text={w.body} />{w.link_url && <a className="btn sm pri" href={w.link_url}>{w.link_label || "Learn more"}</a>}</section>)}
          <AdSlot placement="dashboard" />
          <FreelancerHome notices={notices} sb={s.supabase} userId={s.user.id} todo={todo} todoError={!!actsError} today={clock.today} todayFallback={clock.fallback}
            unread={unreadError ? null : unread ?? 0} staff={{ orgName: sm.orgs.name, orgId: sm.org_id }} />
        </Shell>
      );
    }
  }
  // Event planners (company office, not dual-role, membership lookup ok) get the planner home.
  const pm = s.memberships[0];
  if (featureOn("planner_home") && !s.isFreelancer && !s.membershipsError && pm?.orgs?.kind === "planner") {
    return (
      <Shell name={s.profile?.full_name ?? s.user.email ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/" title="Dashboard">
        <div className="home-hero"><div className="head"><div><h1>{first ? `Hi ${first}` : "Welcome"}</h1>
          <p className="sub">{pm.orgs.name} · {actsError ? "Couldn't load your to-do list" : todo.length ? `${todo.length} thing${todo.length === 1 ? "" : "s"} need${todo.length === 1 ? "s" : ""} you` : "You're all caught up"}</p></div></div></div>
        <Flash msg={sp.msg} err={sp.err} />
        {welcome.map((w) => <section key={w.id} className="box sec welcome" data-testid="welcome"><h2 style={{ marginTop: 0 }}>{w.title}</h2><Markdown text={w.body} />{w.link_url && <a className="btn sm pri" href={w.link_url}>{w.link_label || "Get started"}</a>}</section>)}
        <AdSlot placement="dashboard" />
        <PlannerHome notices={notices} sb={s.supabase} orgId={pm.org_id} orgName={pm.orgs.name} todo={todo} todoError={!!actsError} events={list as unknown as Parameters<typeof PlannerHome>[0]["events"]}
          eventsError={!!eventsError} today={clock.today} todayFallback={clock.fallback} />
      </Shell>
    );
  }
  // Crew desk: labor-provider office staff, and a production company's Labor department (non-admins). For a production
  // member the department comes from their membership row; if that lookup fails they get the production dashboard below.
  const m0 = s.memberships[0];
  const deskOn = featureOn("crew_desk_home");
  const deptQ = deskOn && !s.isFreelancer && !s.membershipsError && m0?.orgs?.kind === "production"
    ? await s.supabase.from("memberships").select("department").eq("org_id", m0.org_id).eq("user_id", s.user.id).maybeSingle()
    : { data: null };
  const deskOrg = !deskOn ? null : crewDeskOrg(s, (deptQ.data as { department: string | null } | null)?.department ?? null);
  if (deskOrg && m0) {
    // Technicians on the company's own staff roster aren't office staff.
    const tech = await s.supabase.rpc("is_inhouse_tech", { p_org: deskOrg });
    if (!tech.error && tech.data === false) {
      const orgName = m0.orgs.name;
      return (
        <Shell name={s.profile?.full_name ?? s.user.email ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/" title="Dashboard">
          <div className="home-hero"><div className="head"><div><h1>{first ? `Hi ${first}` : "Welcome"}</h1>
            <p className="sub">{orgName}{m0.orgs.kind === "production" ? " · Labor department" : ""} · {actsError ? "Couldn't load your to-do list" : todo.length ? `${todo.length} thing${todo.length === 1 ? "" : "s"} need${todo.length === 1 ? "s" : ""} you` : "You're all caught up"}</p></div></div></div>
          <Flash msg={sp.msg} err={sp.err} />
          {welcome.map((w) => <section key={w.id} className="box sec welcome" data-testid="welcome"><h2 style={{ marginTop: 0 }}>{w.title}</h2><Markdown text={w.body} />{w.link_url && <a className="btn sm pri" href={w.link_url}>{w.link_label || "Get started"}</a>}</section>)}
          <AdSlot placement="dashboard" />
          <CrewDeskHome notices={notices} sb={s.supabase} laborOrg={deskOrg} orgName={orgName} kind={m0.orgs.kind === "labor" ? "labor" : "department"} todo={todo} todoError={!!actsError}
            today={clock.today} todayFallback={clock.fallback} />
        </Shell>
      );
    }
  }
  // Production office staff get the production dashboard. In-house technicians (they see only their own bookings) and
  // dual-role accounts keep this shared page; if the technician check fails, the shared page is used (fail closed).
  const prodOrg = featureOn("production_home") ? isProductionMember(s) : null;
  if (prodOrg) {
    const [tech, gear] = await Promise.all([s.supabase.rpc("is_inhouse_tech", { p_org: prodOrg }), s.supabase.rpc("sees_gear", { p_org: prodOrg })]);
    if (!tech.error && tech.data === false) {
      const orgName = s.memberships[0]?.orgs?.name ?? "Your company";
      return (
        <Shell name={s.profile?.full_name ?? s.user.email ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/" title="Dashboard">
          <div className="home-hero"><div className="head"><div><h1>{first ? `Hi ${first}` : "Welcome"}</h1>
            <p className="sub">{orgName} · {actsError ? "Couldn't load your to-do list" : todo.length ? `${todo.length} thing${todo.length === 1 ? "" : "s"} need${todo.length === 1 ? "s" : ""} you` : "You're all caught up"}</p></div></div></div>
          <Flash msg={sp.msg} err={sp.err} />
          {welcome.map((w) => <section key={w.id} className="box sec welcome" data-testid="welcome"><h2 style={{ marginTop: 0 }}>{w.title}</h2><Markdown text={w.body} />{w.link_url && <a className="btn sm pri" href={w.link_url}>{w.link_label || "Get started"}</a>}</section>)}
          <AdSlot placement="dashboard" />
          <ProductionHome notices={notices} sb={s.supabase} orgId={prodOrg} orgName={orgName} todo={todo} todoError={!!actsError} events={list as unknown as ProdEvent[]} eventsError={!!eventsError}
            today={clock.today} todayFallback={clock.fallback} unread={unreadError ? null : unread ?? 0} seesGear={gear.data === true} gearError={!!gear.error} />
        </Shell>
      );
    }
  }
  const current = list.filter((e) => e.end_date >= clock.today && !["cancelled", "canceled"].includes(e.status.toLowerCase()));
  const calendar = (where: "side" | "phone") => (
    <MiniMonth where={where} today={clock.today} mainLabel="Show day" error={eventsError ? "your shows" : null}
      main={list.filter((e) => !["cancelled", "canceled"].includes(e.status.toLowerCase())).flatMap((e) => datesInMonth(e.start_date, e.end_date, clock.today.slice(0, 7)))} />
  );
  return (
    <Shell name={s.profile?.full_name ?? s.user.email ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/" title="Dashboard">
      <div className="home-hero">
        <div className="head"><div><h1>{first ? `Hi ${first}` : "Shows"}</h1><p className="sub">{todo.length ? `${todo.length} thing${todo.length === 1 ? "" : "s"} need${todo.length === 1 ? "s" : ""} you` : "You're all caught up"} · {list.length} show{list.length === 1 ? "" : "s"} shared with you</p></div></div>
      </div>
      <Flash msg={sp.msg} err={sp.err} />
      {welcome.map((w) => <section key={w.id} className="box sec welcome" data-testid="welcome"><h2 style={{ marginTop: 0 }}>{w.title}</h2><Markdown text={w.body} />{w.link_url && <a className="btn sm pri" href={w.link_url}>{w.link_label || "Get started"}</a>}</section>)}
      <AdSlot placement="dashboard" />
      <div className="ph" id="dashboard-calendar" data-testid="shared-home">
        {calendar("phone")}
        {notices}
        <div className="ph-glance" data-testid="home-stats">
          <Link href="/notifications" className={`box ph-tile${todo.length ? " hot" : ""}`}><span>Action required</span><b data-testid="stat-actions">{actsError ? "—" : todo.length}</b></Link>
          <Link href="/notifications" className="box ph-tile"><span>Unread notices</span><b>{unreadError ? "—" : unread ?? 0}</b></Link>
          <Link href="/#upcoming-shows" className="box ph-tile"><span>Current shows</span><b>{eventsError ? "—" : current.length}</b></Link>
          {s.isFreelancer && <Link href="/schedule?v=agenda" className={`box ph-tile${pending ? " hot" : ""}`}><span>Booking offers</span><b>{pending ?? "—"}</b></Link>}
        </div>
        <div className="ph-cols">
          <div className="ph-main">
            <section className="box ph-lead" data-testid="home-actions">
              <div className="bh"><h2>Action required</h2>{todo.length > 5 && <Link href="/notifications" className="ph-more">See all {todo.length}</Link>}</div>
              {actsError ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load your to-do list. Refresh the page to try again.</div> : todo.length === 0 ? <div className="empty">Nothing waiting on you.</div> : (
                <div className="list">{todo.slice(0, 5).map((a, i) => (
                  <Link key={i} href={a.kind === "change" && approvalsOn ? "/approvals" : a.link} className="hrow" data-testid="home-action"><span><b>{a.title}</b><div className="small mut">{a.event_name}{a.due ? ` · ${fmtDate(a.due)}` : ""}</div></span><span className="small">Open →</span></Link>
                ))}</div>
              )}
            </section>
            {s.isFreelancer && (pending ?? 0) > 0 && (
              <section className="box sec"><div className="row"><b>You have {pending} booking offer{pending === 1 ? "" : "s"} waiting.</b><Link className="btn pri sm" href="/schedule?v=agenda" style={{ marginLeft: "auto" }}>Review offers</Link></div></section>
            )}
            <section className="box sec" id="upcoming-shows" data-testid="home-shows">
              <div className="bh"><h2>Your shows</h2><Link href="/history" className="ph-more">History</Link></div>
              {eventsError ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load your shows. Refresh the page to try again.</div>
                : current.length === 0 ? <div className="empty">No current shows are shared with you.</div> : <ShowRows shows={current} />}
            </section>
          </div>
          <aside className="ph-side">
            {calendar("side")}
          </aside>
        </div>
      </div>
    </Shell>
  );
}
