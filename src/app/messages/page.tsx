import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { groupPhotoUrls } from "@/lib/group-photos";
import { GROUPS_FLAG, type GroupRow } from "@/lib/groups";
import GroupIcon from "./groups/GroupIcon";
import type { ReferralPeer } from "@/lib/referrals";
import { myAction } from "./groups/actions";
import "./groups/groups.css";

// Messages. For now it holds Announcements (sent from MAVS Admin > Communications); groups
// appear above them when the message_groups switch is on.
type M = { id: number; subject: string; category: string; at: string; read: boolean };
export default async function Messages({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser();
  const sp = await searchParams;
  const on = featureOn(GROUPS_FLAG);
  const [{ data, error }, gr, cr] = await Promise.all([s.supabase.rpc("my_messages"), on ? s.supabase.rpc("my_groups") : null, s.supabase.rpc("my_referral_chats")]);
  const chats = (cr.data ?? []) as ReferralPeer[];
  const groups = (gr?.data ?? []) as GroupRow[];
  const off = !!gr?.error?.message?.includes("turned off");
  const urls = await groupPhotoUrls(s.supabase, groups.map((g) => g.photo));
  const list = (data ?? []) as M[];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/messages" title="Messages">
      <div className="head"><div><h1>Messages</h1><p className="sub">MyAVSpace account notices and news are under Announcements. Choose what you get in <Link href="/settings#messages">Settings</Link>.</p></div></div>
      {chats.length > 0 && <section className="box sec"><h2 style={{ marginTop: 0 }}>Referral chats</h2>
        {chats.map((p) => <Link key={p.id} href={`/messages/referrals/${p.id}`} className="acct-sum"
          style={{ display: "flex", borderBottom: "1px solid var(--line)" }}>{p.name}</Link>)}
      </section>}
      {on && <Flash msg={sp.msg} err={sp.err} />}
      {on && !off && <section className="box sec" data-testid="groups"><div className="row" style={{ justifyContent: "space-between" }}><h2 style={{ margin: 0 }}>Groups</h2><Link className="btn sm pri" href="/messages/groups/new" data-testid="group-create">New group</Link></div>
        {gr?.error ? <div className="empty" data-testid="load-error">Groups couldn&apos;t load. Refresh to try again.</div> : !groups.length ? <div className="empty">No groups yet. Create one, or open a link someone sent you.</div> : groups.map((g) => {
          const body = <><GroupIcon title={g.title} color={g.color} url={urls.get(g.photo ?? "")} /><span className="acct-who">{g.unread ? <b>{g.title}</b> : g.title}</span>
            <span className="acct-chips">{g.unread > 0 && <span className="chip blue">{g.unread > 99 ? "99+" : g.unread} new</span>}{g.status === "pending" && <span className="chip">Waiting for approval</span>}{g.paused && <span className="chip red">Paused</span>}{g.closed && <span className="chip">Closed</span>}{g.muted && <span className="chip">Muted</span>}</span></>;
          return g.status === "pending" ? <div key={g.id} className="acct-sum grp-row" style={{ cursor: "default" }}>{body}<form action={myAction}><input type="hidden" name="group" value={g.id} /><button className="btn sm" name="action" value="cancel">Cancel request</button></form></div>
            : <Link key={g.id} href={`/messages/groups/${g.id}`} className="acct-sum grp-row" style={{ textDecoration: "none", color: "inherit", borderBottom: "1px solid var(--line)" }} data-testid="group-row">{body}</Link>; })}</section>}
      <section className="box sec"><h2 style={{ marginTop: 0 }}>Announcements</h2>{error ? <div className="empty" data-testid="load-error">Announcements couldn&apos;t load. Refresh to try again.</div> : !list.length ? <div className="empty">No announcements yet.</div> : list.map((m) => (
        <Link key={m.id} href={`/messages/${m.id}`} className="acct-sum" style={{ display: "flex", textDecoration: "none", color: "inherit", borderBottom: "1px solid var(--line)" }} data-testid="msg-row">
          <span className="acct-who">{m.read ? m.subject : <b>{m.subject}</b>}</span>
          <span className="acct-chips">{!m.read && <span className="chip blue">New</span>}<span className="chip">{m.category === "service" ? "Account notice" : "News"}</span></span>
          <span className="small mut acct-date">{new Date(m.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
        </Link>))}</section>
    </Shell>
  );
}
