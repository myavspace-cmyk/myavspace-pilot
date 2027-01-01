import Link from "next/link";
import { redirect } from "next/navigation";
import Shell from "@/app/Shell";
import DashboardSchedule from "@/app/DashboardSchedule";
import { requireUser } from "@/lib/session";
import { platformToday } from "@/lib/freelancer-home";

// The full show calendar (year, month, week, agenda, upcoming and past shows), on its own page since 2026-12-31. The small
// calendar on every dashboard links here. Shows only what the signed-in person can already read.
type Ev = { id: string; name: string; venue: string; city: string; start_date: string; end_date: string; status: string; production_org: string;
  planner: { name: string } | null; production: { name: string } | null; labor: { name: string } | null };

export default async function Calendar({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  // This address used to forward to the personal schedule; results of answering an offer still belong there.
  if (sp.msg || sp.err) {
    const q = new URLSearchParams({ v: "agenda" });
    if (sp.msg) q.set("msg", sp.msg);
    if (sp.err) q.set("err", sp.err);
    redirect(`/schedule?${q}`);
  }
  const s = await requireUser();
  const [{ data: events, error: readError, count }, todayRpc] = await Promise.all([
    s.supabase.from("events")
      .select("id, name, venue, city, start_date, end_date, status, production_org, planner:planner_org(name), production:production_org(name), labor:labor_org(name)", { count: "exact" })
      .order("start_date"),
    s.supabase.rpc("pilot_today"),
  ]);
  const list = (events ?? []) as unknown as Ev[];
  // A capped response cannot represent the complete calendar.
  const error = !!readError || (count != null && count > list.length);
  // Every team on each show you can see: in-house, outside companies, or (for an outside company) just your own.
  const { data: shares } = list.length
    ? await s.supabase.from("staffing_requests").select("event_id, labor_org").in("event_id", list.map((e) => e.id)).not("labor_org", "is", null)
    : { data: [] as { event_id: string; labor_org: string }[] };
  const shareOrgs = [...new Set((shares ?? []).map((x) => x.labor_org as string))];
  const { data: names } = shareOrgs.length ? await s.supabase.from("orgs").select("id, name").in("id", shareOrgs) : { data: [] as { id: string; name: string }[] };
  const orgName = new Map(((names ?? []) as { id: string; name: string }[]).map((o) => [o.id, o.name]));
  const teams = (e: Ev): string[] => [...new Set(((shares ?? []) as { event_id: string; labor_org: string }[]).filter((x) => x.event_id === e.id)
    .map((x) => x.labor_org === e.production_org ? "In-house team" : orgName.get(x.labor_org)).filter((n): n is string => !!n))];
  const clock = platformToday(todayRpc);
  return (
    <Shell name={s.profile?.full_name ?? s.user.email ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/calendar" title="Calendar">
      <div className="head"><div><h1>Calendar</h1><p className="sub">Every show shared with you</p></div>
        <div className="acts">{s.isFreelancer && <Link className="btn sm" href="/schedule">My schedule</Link>}<Link className="btn sm" href="/">Dashboard</Link></div></div>
      <DashboardSchedule today={clock.today} clockFallback={clock.fallback} month={sp.month} view={sp.view} date={sp.date} error={error}
        shows={list.map((e) => { const t = teams(e); return { ...e, plannerName: e.planner?.name ?? null, productionName: e.production?.name ?? null,
          laborNames: t.length ? t : e.labor?.name ? [e.labor.name] : [] }; })} />
    </Shell>
  );
}
