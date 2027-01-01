import { companyStaff } from "@/lib/company-scope";
import { platformToday, showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import Shell, { fmtDate } from "@/app/Shell";
import { requireUser } from "@/lib/session";
import Flash from "@/app/Flash";
import { markRead, removeNotification } from "./actions";
import "@/app/dashboard-notices.css";

type N = { id: string; kind: string; title: string; link: string | null; read_at: string | null; created_at: string };
type A = { kind: string; title: string; event_name: string; link: string; due: string | null };

export default async function Notifications({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  // Only the signed-in account's notices (RLS also enforces this). The same filter feeds the dashboard and bell counts.
  const [{ data: notes, error: notesErr }, { data: acts, error: actsErr }, todayRpc] = await Promise.all([
    s.supabase.from("notifications").select("id, kind, title, link, read_at, created_at").eq("user_id", s.user.id).order("created_at", { ascending: false }).limit(100),
    s.supabase.rpc("action_items"),
    s.supabase.rpc("pilot_today"),
  ]);
  const list = (notes ?? []) as N[]; const items = (acts ?? []) as A[];
  const unread = list.filter((n) => !n.read_at).length;
  // Platform date (pilot_today); if that call fails, the Chicago date, so "Overdue" never silently disappears.
  const clock = platformToday(todayRpc);
  const today = clock.today;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/notifications" title="Notifications">
      <div className="head"><div><h1>Notifications</h1><p className="sub">What needs you, and what changed on your shows</p></div>
        {unread > 0 && <form action={markRead} className="acts"><button className="btn sm" data-testid="mark-all-read">Mark all read</button></form>}</div>
      <Flash err={sp.err} />
      {clock.fallback && <div className="flash small" role="status" data-testid="clock-fallback">Couldn&apos;t read the platform date; &quot;overdue&quot; uses the default platform time zone (Chicago).</div>}
      <section className="box" data-testid="notif-list">
        <div className="bh"><h2>Recent</h2>{unread > 0 && <span className="chip blue" data-testid="unread-count">{unread} new</span>}</div>
        {notesErr ? <div className="empty" data-testid="notif-error">Notifications couldn&apos;t load. Refresh to try again.</div> : list.length === 0 ? <div className="empty" data-testid="notif-empty">No notifications yet.</div> : (
          <div className="list">{list.map((n) => (
            <form key={n.id} action={markRead} className="hrow" data-testid="notification" data-unread={n.read_at ? "0" : "1"} style={{ fontWeight: n.read_at ? 400 : 600 }}>
              <input type="hidden" name="id" value={n.id} /><input type="hidden" name="back" value="/notifications" /><input type="hidden" name="go" value={n.link ?? "/notifications"} />
              <button className="linkish" style={{ flex: 1, background: "none", border: 0, padding: 0, textAlign: "left", color: "inherit", font: "inherit", cursor: "pointer" }}>{!n.read_at && <span style={{ color: "var(--red, #e5322d)" }}>● </span>}{n.title}</button>
              <span className="small mut" style={{ whiteSpace: "nowrap" }}>{new Date(n.created_at).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
              <button className="notif-x" formAction={removeNotification} aria-label={`Delete notification: ${n.title}`} title="Delete" data-testid="notif-delete">×</button>
            </form>
          ))}</div>
        )}
      </section>
      <section className="box" data-testid="action-required" style={{ marginTop: 14 }}>
        <div className="bh"><h2>Action Required</h2><span className="chip red">{actsErr ? "—" : items.length}</span></div>
        {actsErr ? <div className="empty" data-testid="actions-error">Action items couldn&apos;t load. Refresh to try again.</div> : items.length === 0 ? <div className="empty">You&apos;re all caught up.</div> : (
          <div className="list">{items.map((a, i) => {
            const overdue = a.due && a.due < today;
            return (
              <Link key={i} href={a.link} className="app-row" data-testid="action-item" style={{ textDecoration: "none", color: "inherit" }}>
                <span className={`chip ${overdue ? "red" : "amber"}`}>{overdue ? "Overdue" : a.due ? `Due ${fmtDate(a.due)}` : "To do"}</span>
                <div><b>{a.title}</b><div className="small mut">{a.event_name}</div></div><span className="small fx-open" style={{ color: "var(--blue)" }}>Open →</span>
              </Link>
            );
          })}</div>
        )}
      </section>
    </Shell>
  );
}
