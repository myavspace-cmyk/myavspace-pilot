import Link from "next/link";
import Shell, { Chip, fmtDate } from "./Shell";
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
  const first = (s.profile?.full_name ?? "").split(" ")[0];
  return (
    <Shell name={s.profile?.full_name ?? s.user.email ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/" title="Shows">
      <div className="head"><div><h1>{first ? `Hi ${first}` : "Shows"}</h1><p className="sub">{list.length} show{list.length === 1 ? "" : "s"} shared with you</p></div></div>
      <div className="sim-note pilot-note">Invite-only pilot. Every company, person and show here is fictional.</div>
      <Flash msg={sp.msg} err={sp.err} />
      {s.isFreelancer && (pending ?? 0) > 0 && (
        <div className="box sec"><div className="row"><b>You have {pending} booking offer{pending === 1 ? "" : "s"} waiting.</b><Link className="btn pri sm" href="/schedule?v=agenda" style={{ marginLeft: "auto" }}>Review offers</Link></div></div>
      )}
      {list.length === 0 ? <div className="empty">No shows are shared with you yet.</div> : (
        <div className="cards">
          {list.map((e) => (
            <Link key={e.id} href={`/events/${e.id}`} className="box evcard" data-testid="event-card">
              <div className="row"><h3>{e.name}</h3><span style={{ marginLeft: "auto" }}><Chip s={e.status} /></span></div>
              <div className="small">{fmtDate(e.start_date)}{e.end_date !== e.start_date ? ` – ${fmtDate(e.end_date)}` : ""}</div>
              <div className="small mut">{[e.venue, e.city].filter(Boolean).join(", ")}</div>
              <div className="kv small" style={{ marginTop: 4 }}>
                <span className="mut">Planner</span><span>{e.planner?.name ?? "—"}</span>
                <span className="mut">Production</span><span>{e.production?.name ?? "—"}</span>
                <span className="mut">Labor</span><span>{e.labor?.name ?? "Not routed"}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </Shell>
  );
}
