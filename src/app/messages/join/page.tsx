import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { featureOn } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { AI_NOTE, GROUPS_FLAG, INVITE_COOKIE, isToken } from "@/lib/groups";
import { joinGroup, skipInvite } from "../groups/actions";
import GroupIcon from "../groups/GroupIcon";
import "../groups/groups.css";

type Preview = { id: string; title: string; details: string; color: string; approve: boolean; members: number; ai?: boolean; mine: string | null };
export default async function JoinGroup({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const token = (await cookies()).get(INVITE_COOKIE)?.value;
  if (!featureOn(GROUPS_FLAG) || !isToken(token)) redirect("/messages");
  const sp = await searchParams; const s = await requireUser();
  const { data, error } = await s.supabase.rpc("msg_group_preview", { p_token: token });
  const g = data as Preview | null;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/messages" title="Messages">
      <div className="head"><div><h1>Join a group</h1></div></div><Flash err={sp.err} />
      <section className="box sec">{error || !g ? <><div className="empty" data-testid="invite-bad">{error ? "This invite couldn't load. Refresh to try again." : "This group link doesn't work anymore. Ask for a new one."}</div><form action={skipInvite}><button className="btn sm">Go to Messages</button></form></> : <>
        <div className="row"><GroupIcon title={g.title} color={g.color} size={48} /><div><h2 style={{ margin: 0 }}>{g.title}</h2><span className="small mut">{g.members} {g.members === 1 ? "member" : "members"}</span></div></div>
        {g.details && <p style={{ whiteSpace: "pre-wrap" }}>{g.details}</p>}
        {g.mine === "active" ? <Link className="btn pri" href={`/messages/groups/${g.id}`}>Open group</Link> : g.mine === "pending" ? <p>You asked to join. You&apos;ll get a notification when a group admin lets you in.</p> : <>
          <p className="small mut">{g.approve ? "A group admin approves new members. " : ""}Members will see your name and photo, not your email or phone number.{g.ai ? ` ${AI_NOTE}` : ""}</p>
          <div className="row"><form action={joinGroup}><button className="btn pri" data-testid="group-join">{g.approve ? "Ask to join" : "Join group"}</button></form><form action={skipInvite}><button className="btn">Not now</button></form></div></>}</>}</section>
    </Shell>
  );
}
