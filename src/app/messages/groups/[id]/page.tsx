import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { featureOn } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { groupPhotoUrls } from "@/lib/group-photos";
import { AI_NOTE, GROUPS_FLAG, isId, type Group, type Msg } from "@/lib/groups";
import { deleteMessage, reportMessage } from "../actions";
import { Composer, Live } from "../client";
import GroupIcon from "../GroupIcon";
import "../groups.css";

export default async function GroupChat({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  if (!featureOn(GROUPS_FLAG)) redirect("/messages");
  const { id } = await params; if (!isId(id)) notFound();
  const sp = await searchParams; const s = await requireUser();
  const before = /^\d{1,15}$/.test(sp.before ?? "") ? Number(sp.before) : null;
  const [a, b] = await Promise.all([s.supabase.rpc("my_group", { p_id: id }), s.supabase.rpc("my_group_messages", { p_id: id, p_before: before })]);
  const g = a.data as Group | null; const list = (b.data ?? []) as Msg[];
  if (!a.error && !g) notFound();
  const urls = await groupPhotoUrls(s.supabase, [g?.photo ?? null, ...list.map((m) => m.photo)]);
  const admin = g?.role !== "member"; const creator = g?.people.find((p) => p.role === "creator")?.id;
  const active = g?.people.filter((p) => p.status === "active").length ?? 0; const waiting = g?.people.filter((p) => p.status === "pending").length ?? 0;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/messages" title="Messages">
      {a.error || !g ? <><div className="flash err" data-testid="load-error">This group couldn&apos;t load. Refresh to try again.</div><Link className="btn sm" href="/messages">Messages</Link></> : <div style={{ "--gc": g.color } as React.CSSProperties}>
        <div className="grp-top"><GroupIcon title={g.title} color="rgba(0,0,0,.25)" url={urls.get(g.photo ?? "")} size={44} />
          <div><h1>{g.title}</h1><p>{active} {active === 1 ? "member" : "members"}{waiting > 0 ? ` · ${waiting} waiting to join` : ""}</p></div>
          <Link className="btn sm" href={`/messages/groups/${id}/settings`} data-testid="group-settings">{admin ? "Manage" : "Details"}</Link></div>
        <Flash msg={sp.msg} err={sp.err} />
        {g.paused && <p className="flash err">MyAVSpace paused this group{g.pause_reason && admin ? `: ${g.pause_reason}` : ""}. You can read it, but nobody can post.</p>}
        {(g.to_review ?? 0) > 0 && <p className="flash"><Link href={`/messages/groups/${id}/review`} data-testid="to-review">{g.to_review} {g.to_review === 1 ? "message needs" : "messages need"} your review</Link></p>}
        {g.closed && <p className="flash ok">This group is closed. You can still read it.</p>}
        <section className="box sec">
          {list.length === 50 && <p><Link className="btn sm" href={`/messages/groups/${id}?before=${list[0].id}`}>Older messages</Link></p>}
          {b.error ? <div className="empty" data-testid="load-error">Messages couldn&apos;t load. Refresh to try again.</div> : !list.length ? <div className="empty">No messages yet.</div> :
            <div className="grp-list">{list.map((m) => <div key={m.id} className={`grp-msg${m.mine ? " mine" : ""}`} data-testid="group-msg">
              <span className="small mut">{m.mine ? "You" : m.name} · {new Date(m.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET</span>
              {m.deleted ? <p className="small mut" style={{ margin: 0 }}>Message deleted</p> : <>
                <div className="grp-bub">{m.photo && (urls.get(m.photo)
                  // eslint-disable-next-line @next/next/no-img-element -- short-lived private link
                  ? <img src={urls.get(m.photo)} alt={`Photo from ${m.name}`} /> : <span>Photo unavailable</span>)}{m.body}</div>
                {m.state && m.state !== "posted" && <p className="small mut" style={{ margin: 0 }} data-testid="msg-state">{m.state === "checking" || m.state === "held" ? "Waiting for review. Only you and group admins can see this." : "Not posted. Only you can see this."}</p>}
                {m.care && <p className="small" style={{ margin: 0 }}>If you&apos;re having a hard time or thinking about hurting yourself, you can call or text 988 any time in the U.S. In an emergency, call 911.</p>}
                <details><summary>More</summary>
                  {(m.mine || (admin && (g.role === "creator" || m.author !== creator))) && <form action={deleteMessage}><input type="hidden" name="group" value={id} /><input type="hidden" name="message" value={m.id} /><button className="btn sm danger">Delete</button></form>}
                  {!m.mine && <form action={reportMessage}><input type="hidden" name="group" value={id} /><input type="hidden" name="message" value={m.id} />
                    <label className="f">What&apos;s wrong with it?<input name="why" required minLength={3} maxLength={500} /></label><button className="btn sm">Report to MyAVSpace</button></form>}</details></>}
            </div>)}</div>}
          {before ? <p><Link className="btn sm" href={`/messages/groups/${id}`}>Newest messages</Link></p> : <>
            <Live group={id} last={list.at(-1)?.id ?? 0} />
            {g.may_post ? <><Composer group={id} photos={g.may_photo} max={g.max_message} />{g.ai_available && g.ai_mod && <p className="small mut" data-testid="ai-note">{AI_NOTE}</p>}</> : !g.paused && !g.closed && <p className="small mut">Only some members can text in this group.</p>}</>}
        </section></div>}
    </Shell>
  );
}
