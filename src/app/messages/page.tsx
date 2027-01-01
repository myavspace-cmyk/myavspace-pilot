import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import Shell from "@/app/Shell";
import { requireUser } from "@/lib/session";

// Messages. For now it holds Announcements (sent from MAVS Admin > Communications); show, direct and group chats come later.
type M = { id: number; subject: string; category: string; at: string; read: boolean };
export default async function Messages() {
  const s = await requireUser();
  const { data, error } = await s.supabase.rpc("my_messages");
  const list = (data ?? []) as M[];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/messages" title="Messages">
      <div className="head"><div><h1>Messages</h1><p className="sub">MyAVSpace account notices and news are under Announcements. Choose what you get in <Link href="/settings#messages">Settings</Link>.</p></div></div>
      <section className="box sec"><h2 style={{ marginTop: 0 }}>Announcements</h2>{error ? <div className="empty" data-testid="load-error">Announcements couldn&apos;t load. Refresh to try again.</div> : !list.length ? <div className="empty">No announcements yet.</div> : list.map((m) => (
        <Link key={m.id} href={`/messages/${m.id}`} className="acct-sum" style={{ display: "flex", textDecoration: "none", color: "inherit", borderBottom: "1px solid var(--line)" }} data-testid="msg-row">
          <span className="acct-who">{m.read ? m.subject : <b>{m.subject}</b>}</span>
          <span className="acct-chips">{!m.read && <span className="chip blue">New</span>}<span className="chip">{m.category === "service" ? "Account notice" : "News"}</span></span>
          <span className="small mut acct-date">{new Date(m.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
        </Link>))}</section>
    </Shell>
  );
}
