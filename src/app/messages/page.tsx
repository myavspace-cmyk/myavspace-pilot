import Link from "next/link";
import Shell from "@/app/Shell";
import { requireUser } from "@/lib/session";

// Messages from MyAVSpace (sent from MAVS Admin > Communications).
type M = { id: number; subject: string; category: string; at: string; read: boolean };
export default async function Messages() {
  const s = await requireUser();
  const { data } = await s.supabase.rpc("my_messages");
  const list = (data ?? []) as M[];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/messages" title="Messages">
      <div className="head"><div><h1>Messages from MyAVSpace</h1><p className="sub">Account notices and news. Choose what you get in <Link href="/settings#messages">Settings</Link>.</p></div></div>
      <section className="box sec">{!list.length ? <div className="empty">No messages yet.</div> : list.map((m) => (
        <Link key={m.id} href={`/messages/${m.id}`} className="acct-sum" style={{ display: "flex", textDecoration: "none", color: "inherit", borderBottom: "1px solid var(--line)" }} data-testid="msg-row">
          <span className="acct-who">{m.read ? m.subject : <b>{m.subject}</b>}</span>
          <span className="acct-chips">{!m.read && <span className="chip blue">New</span>}<span className="chip">{m.category === "service" ? "Account notice" : "News"}</span></span>
          <span className="small mut acct-date">{new Date(m.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
        </Link>))}</section>
    </Shell>
  );
}
