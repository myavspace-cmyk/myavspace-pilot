import Link from "next/link";
import Shell, { fmtDate } from "./Shell";
import Flash from "./Flash";
import { requireUser } from "@/lib/session";

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data: events } = await s.supabase.from("events")
    .select("id, name, venue, city, start_date, end_date, status, planner:planner_org(name), production:production_org(name), labor:labor_org(name)")
    .order("start_date");
  const { count: pending } = await s.supabase.from("offers").select("id", { count: "exact", head: true })
    .eq("freelancer_id", s.user.id).eq("status", "sent");
  type Ev = { id: string; name: string; venue: string; city: string; start_date: string; end_date: string; status: string;
    planner: { name: string } | null; production: { name: string } | null; labor: { name: string } | null };
  const list = (events ?? []) as unknown as Ev[];
  return (
    <Shell name={s.profile?.full_name ?? s.user.email ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/">
      <Flash msg={sp.msg} err={sp.err} />
      {s.isFreelancer && (pending ?? 0) > 0 && (
        <p className="ok">You have {pending} booking offer{pending === 1 ? "" : "s"} waiting. <Link href="/calendar">Open my calendar</Link></p>
      )}
      <h1>Shows</h1>
      {list.length === 0 ? <p className="muted card">No shows are shared with you yet.</p> : (
        <div className="grid">
          {list.map((e) => (
            <Link key={e.id} href={`/events/${e.id}`} className="card ev" data-testid="event-card">
              <div className="row"><b>{e.name}</b><span className={`status s-${e.status}`}>{e.status}</span></div>
              <div className="muted">{fmtDate(e.start_date)}{e.end_date !== e.start_date ? ` to ${fmtDate(e.end_date)}` : ""}</div>
              <div className="muted">{[e.venue, e.city].filter(Boolean).join(", ")}</div>
              <div className="tiny">Planner: {e.planner?.name ?? "—"} · Production: {e.production?.name ?? "—"} · Labor: {e.labor?.name ?? "not routed"}</div>
            </Link>
          ))}
        </div>
      )}
    </Shell>
  );
}
