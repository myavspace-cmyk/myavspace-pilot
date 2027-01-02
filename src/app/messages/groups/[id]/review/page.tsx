import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { featureOn } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { groupPhotoUrls } from "@/lib/group-photos";
import { GROUPS_FLAG, WHY, isId, type Group, type Waiting } from "@/lib/groups";
import { reviewMessage } from "../../actions";
import "../../groups.css";

// Creator and sub admins: messages the AI check held, and any it couldn't check.
export default async function GroupReview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  if (!featureOn(GROUPS_FLAG)) redirect("/messages");
  const { id } = await params; if (!isId(id)) notFound();
  const sp = await searchParams; const s = await requireUser();
  const [a, b] = await Promise.all([s.supabase.rpc("my_group", { p_id: id }), s.supabase.rpc("my_group_review", { p_id: id })]);
  const g = a.data as Group | null; const list = (b.data ?? []) as Waiting[];
  if (!a.error && !g) notFound();
  if (g && g.role === "member") redirect(`/messages/groups/${id}`);
  const urls = await groupPhotoUrls(s.supabase, list.map((m) => m.photo));
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/messages" title="Messages">
      <div className="head"><div><h1>Messages to review</h1><p className="sub">{g ? `${g.title}. ` : ""}Only you and other group admins see these. Nobody is removed automatically.</p></div><Link className="btn sm" href={`/messages/groups/${id}`}>Open chat</Link></div>
      <Flash msg={sp.msg} err={sp.err} />
      <section className="box sec">{a.error || b.error ? <div className="empty" data-testid="load-error">Messages couldn&apos;t load. Refresh to try again.</div> : !list.length ? <div className="empty">Nothing to review.</div> : list.map((m) => (
        <div key={m.id} className="grp-person" data-testid="review-row">
          <div className="row"><b>{m.mine ? "You" : m.name}</b>{m.unchecked ? <span className="chip">Couldn&apos;t be checked</span> : m.why.length ? m.why.map((w) => <span key={w} className="chip red">{WHY[w] ?? "Needs a look"}</span>) : <span className="chip">Needs a look</span>}</div>
          {m.body && <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.body}</p>}
          {m.photo && <details><summary className="btn sm">Show photo</summary>{urls.get(m.photo)
            // eslint-disable-next-line @next/next/no-img-element -- short-lived private link
            ? <img src={urls.get(m.photo)} alt={`Waiting photo from ${m.name}`} style={{ maxWidth: "100%", maxHeight: 360, marginTop: 8 }} /> : <p>Photo unavailable</p>}</details>}
          {m.why.includes("self_harm") && <p className="small">This person may be going through something hard. Consider checking in with them. In the U.S., anyone can call or text 988 for support, or 911 in an emergency.</p>}
          <form action={reviewMessage} className="row" style={{ marginTop: 8 }}><input type="hidden" name="group" value={id} /><input type="hidden" name="message" value={m.id} />
            {m.mine && !m.unchecked ? <span className="small mut">Another group admin has to approve your own message.</span> : <button className="btn sm pri" name="ok" value="1">Approve and post</button>}
            <button className="btn sm danger" name="ok" value="0">Don&apos;t post</button></form>
        </div>))}</section>
    </Shell>
  );
}
