import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import PersonAvatar from "@/app/PersonAvatar";
import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { featureOn } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { BACKDROPS, COLORS, GROUPS_FLAG, ROLE, WHO, isId, type Group, type Person } from "@/lib/groups";
import { memberAction, myAction, saveGroup, setInvite } from "../../actions";
import { GroupPhoto, ShareLink } from "../../client";
import "../../groups.css";
import "../../chat.css";

export default async function GroupSettings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  if (!featureOn(GROUPS_FLAG)) redirect("/messages");
  const { id } = await params; if (!isId(id)) notFound();
  const sp = await searchParams; const s = await requireUser();
  const { data, error } = await s.supabase.rpc("my_group", { p_id: id });
  const g = data as Group | null; if (!error && !g) notFound();
  const shell = (body: React.ReactNode) => <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/messages" title="Messages">{body}</Shell>;
  if (!g) return shell(<div className="flash err" data-testid="load-error">This group couldn&apos;t load. Refresh to try again.</div>);
  const h = await headers(); const host = h.get("host") ?? "";
  const site = `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}`;
  const creator = g.role === "creator"; const admin = g.role !== "member"; const live = !g.closed && !g.paused;
  const of = (...st: string[]) => g.people.filter((p) => st.includes(p.status));
  const Act = ({ p, a, label, cls = "" }: { p: Person; a: string; label: string; cls?: string }) => <form action={memberAction}><input type="hidden" name="group" value={id} /><input type="hidden" name="user" value={p.id} />
    <button className={`btn sm ${cls}`} name="action" value={a} aria-label={`${label}: ${p.name}`}>{label}</button></form>;
  const Who = ({ p, children }: { p: Person; children?: React.ReactNode }) => <div className="grp-person" data-testid={`person-${p.status}`}><div className="row"><PersonAvatar name={p.name} photo={p} /><b>{p.name}</b>
    {p.status === "active" && p.role !== "member" && <span className="chip purple">{ROLE[p.role]}</span>}{p.reason && <span className="chip">{p.reason}</span>}</div>{children}</div>;
  const Mine = ({ a, label, cls = "" }: { a: string; label: string; cls?: string }) => <form action={myAction}><input type="hidden" name="group" value={id} /><button className={`btn sm ${cls}`} name="action" value={a}>{label}</button></form>;
  return shell(<>
    <div className="head"><div><h1>{g.title}</h1><p className="sub" style={{ whiteSpace: "pre-wrap" }}>{g.details || "No group details yet."}</p></div><Link className="btn sm" href={`/messages/groups/${id}`}>Open chat</Link></div>
    <Flash msg={sp.msg} err={sp.err} />
    {g.paused && <p className="flash err">MyAVSpace paused this group{admin && g.pause_reason ? `: ${g.pause_reason}` : ""}.</p>}
    {admin && live && of("pending").length > 0 && <section className="box sec"><h2 style={{ marginTop: 0 }}>Waiting to join</h2>{of("pending").map((p) => <Who key={p.id} p={p}><div className="row"><Act p={p} a="approve" label="Approve" cls="pri" /><Act p={p} a="decline" label="Decline" /></div></Who>)}</section>}
    {g.invite && live && <section className="box sec"><h2 style={{ marginTop: 0 }}>Group link</h2>
      <p className="small mut">{!g.invite.on ? "The link is off, so nobody can join with it." : g.join_mode === "approve" ? "Anyone with this link can ask to join. You or a sub admin approve them." : "Anyone with this link can join. New people sign up for MyAVSpace first."}</p>
      {g.invite.on && <ShareLink url={`${site}/g/${g.invite.token}`} title={g.title} />}
      {creator && <form action={setInvite} className="row" style={{ marginTop: 10 }}><input type="hidden" name="group" value={id} /><button className="btn sm" name="action" value={g.invite.on ? "off" : "on"}>{g.invite.on ? "Turn link off" : "Turn link on"}</button><button className="btn sm" name="action" value="new">Replace link</button></form>}</section>}
    {creator && live && <section className="box sec"><h2 style={{ marginTop: 0 }}>Group settings</h2><p className="small mut">Only you can change these.</p>
      <GroupPhoto group={id} has={!!g.photo} />{g.backdrop && <div style={{ marginTop: 8 }}><GroupPhoto group={id} has={!!g.backdrop_photo} backdrop /></div>}
      <form action={saveGroup} className="form" data-testid="group-save" style={{ marginTop: 12 }}><input type="hidden" name="group" value={id} />
        <label className="f full">Group title<input name="title" required minLength={2} maxLength={60} defaultValue={g.title} /></label>
        <label className="f full">Group details<textarea name="details" rows={3} maxLength={1000} defaultValue={g.details} /></label>
        <fieldset className="grp-colors full"><legend className="small">Group color</legend>{COLORS.map(([c, l]) => <label key={c} className="small"><input type="radio" name="color" value={c} defaultChecked={c === g.color} /><i style={{ background: c }} />{l}</label>)}</fieldset>
        {g.backdrop && <fieldset className="bd-pick full"><legend className="small">Chat background</legend>{[...BACKDROPS, ...(g.backdrop_photo ? [["photo", "Your picture"]] : [])].map(([k, l]) => <label key={k}><span className="chat" data-backdrop={k} style={{ "--gc": g.color } as React.CSSProperties} aria-hidden="true" /><span><input type="radio" name="backdrop" value={k} defaultChecked={g.backdrop === k} /> {l}</span></label>)}</fieldset>}
        {g.always_approve ? <p className="small mut full">MyAVSpace requires approval for everyone who joins a group.</p> : <label className="f">Who can join<select name="join_mode" defaultValue={g.join_mode}><option value="link">Anyone with the link</option><option value="approve">People I approve</option></select></label>}
        <label className="f">Who can text<select name="post_mode" defaultValue={g.post_mode}>{WHO.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {g.photos_allowed && <label className="f">Who can add photos<select name="photo_mode" defaultValue={g.photo_mode}>{WHO.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
        {g.ai_available && <label className="f full">AI moderator<select name="ai_mod" defaultValue={g.ai_mod ? "true" : "false"}><option value="true">On: check messages before they post</option><option value="false">Off: post right away</option></select><span className="small mut">Questionable messages wait for you or a sub admin. It never removes anyone. Messages and photos are sent to an AI service to be checked.</span></label>}
        <div className="row full"><button className="btn sm pri">Save group</button></div></form></section>}
    <section className="box sec"><h2 style={{ marginTop: 0 }}>Members ({of("active").length})</h2>{of("active").map((p) => <Who key={p.id} p={p}>
      {live && admin && p.role !== "creator" && p.id !== s.user.id && <div className="row">
        {creator && <Act p={p} a={p.role === "admin" ? "drop_admin" : "make_admin"} label={p.role === "admin" ? "Remove as sub admin" : "Make sub admin"} />}
        {creator && p.role === "member" && g.post_mode === "chosen" && <Act p={p} a={p.can_post ? "post_off" : "post_on"} label={p.can_post ? "Stop texting" : "Allow texting"} />}
        {creator && p.role === "member" && g.photos_allowed && g.photo_mode === "chosen" && <Act p={p} a={p.can_photo ? "photo_off" : "photo_on"} label={p.can_photo ? "Stop photos" : "Allow photos"} />}
        {(creator || p.role === "member") && <details><summary className="btn sm danger">Remove</summary><form action={memberAction} className="form"><input type="hidden" name="group" value={id} /><input type="hidden" name="user" value={p.id} /><input type="hidden" name="action" value="remove" />
          <label className="f">Reason (they&apos;ll see this)<select name="reason" required defaultValue=""><option value="" disabled>Pick a reason</option>{(g.reasons ?? []).map((r) => <option key={r}>{r}</option>)}</select></label>
          <label className="f">Note (needed for Other)<input name="note" maxLength={300} /></label><button className="btn sm danger">Remove {p.name}</button></form></details>}</div>}</Who>)}</section>
    {admin && live && of("removed", "declined").length > 0 && <section className="box sec"><h2 style={{ marginTop: 0 }}>Removed or declined</h2><p className="small mut">They can&apos;t rejoin with the link unless you let them back in.</p>{of("removed", "declined").map((p) => <Who key={p.id} p={p}><Act p={p} a="restore" label="Let back in" /></Who>)}</section>}
    <section className="box sec"><h2 style={{ marginTop: 0 }}>For you</h2><div className="row"><Mine a={g.muted ? "unmute" : "mute"} label={g.muted ? "Turn alerts on" : "Mute alerts"} />
      {!creator && <Mine a="leave" label="Leave group" cls="danger" />}
      {creator && !g.closed && <details><summary className="btn sm danger">Close group</summary><p className="small">Nobody will be able to post or join, and you can&apos;t reopen it. Members can still read it.</p><Mine a="close" label="Close for good" cls="danger" /></details>}</div></section>
  </>);
}
