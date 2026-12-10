import Link from "next/link";
import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import ProfileView from "@/app/pro/ProfileView";
import type { Pro, ProItem } from "@/lib/pro";
import { moderate } from "@/app/admin/support/actions";
import { hideReview, setProfileFlags } from "../actions";
import "@/app/pro/pro.css";

// One technician's profile as MAVS admins see it, with moderation and badge controls.
export default async function AdminProfile({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const s = await requireUser();
  const [{ data }, { data: today }, { data: rows }] = await Promise.all([
    s.supabase.rpc("pro_profile", { p_slug: slug, p_as: null }), s.supabase.rpc("pilot_today"), s.supabase.rpc("admin_profiles", { p_q: slug, p_filter: "" }),
  ]);
  const p = data as Pro | null;
  if (!p) notFound();
  const row = ((rows ?? []) as { id: string; hidden: boolean; moderated_reason: string | null; verified: boolean; background: string; cap: string | null }[]).find((r) => r.id === p.id);
  if (p.viewer !== "admin" || !row) return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/profiles" title="Profile">
    <div className="empty">Sign in to the MAVS admin area to manage this profile.</div></Shell>;
  const back = `/admin/profiles/${slug}`;
  const reason = (ph: string) => <input name="reason" required minLength={5} maxLength={300} placeholder={ph} aria-label="Reason" style={{ flex: "1 1 200px" }} />;
  const itemControl = (it: ProItem) => (
    <form action={moderate} className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 8 }}>
      <input type="hidden" name="type" value="portfolio" /><input type="hidden" name="target" value={it.id} /><input type="hidden" name="back" value={back} />
      <input type="hidden" name="hide" value={it.moderated_at ? "0" : "1"} />{reason(it.moderated_at ? "Why restore" : "Reason the member will see")}
      <button className="btn sm danger">{it.moderated_at ? "Restore" : "Hide project"}</button></form>
  );
  const reviewControl = (id: string) => (
    <form action={hideReview} className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="hide" value="1" /><input type="hidden" name="back" value={back} />
      {reason("Why hide this review")}<button className="btn sm danger">Hide review</button></form>
  );
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/profiles" title={p.name}>
      <div className="head"><div><p className="sub"><Link href="/admin/profiles">← Technician Profiles</Link></p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <section className="box sec" data-testid="admin-profile-controls">
        <div className="grid g2">
          <form action={setProfileFlags} className="form">
            <input type="hidden" name="user" value={p.id} /><input type="hidden" name="back" value={back} />
            <label className="f">Verified account badge<select name="account_verified" defaultValue={row.verified ? "1" : "0"}><option value="1">Verified</option><option value="0">Not verified</option></select></label>
            <label className="f">Background check<select name="background_check" defaultValue={row.background}><option value="none">None</option><option value="pending">Pending</option><option value="passed">Passed</option></select></label>
            <label className="f full">Reason (audit history)<input name="reason" required minLength={5} maxLength={300} /></label>
            <div className="full"><button className="btn pri">Save badges</button></div>
          </form>
          <div>
            <form action={setProfileFlags} className="form">
              <input type="hidden" name="user" value={p.id} /><input type="hidden" name="back" value={back} />
              <label className="f">Visibility limit<select name="visibility_cap" defaultValue={row.cap ?? ""}><option value="">No limit</option><option value="members">Signed-in members only</option><option value="hidden">Hidden from everyone</option></select></label>
              <label className="f">Reason the member will see<input name="reason" required minLength={5} maxLength={300} /></label>
              <div className="full"><button className="btn">Save limit</button></div>
            </form>
            <form action={moderate} className="row" style={{ gap: 6, marginTop: 10, flexWrap: "wrap" }}>
              <input type="hidden" name="type" value="user" /><input type="hidden" name="target" value={p.id} /><input type="hidden" name="back" value={back} />
              <input type="hidden" name="hide" value={row.hidden ? "0" : "1"} />{reason(row.hidden ? "Why restore" : "Reason the member will see")}
              <button className="btn sm danger">{row.hidden ? "Restore profile" : "Hide profile"}</button>
            </form>
            {row.hidden && <p className="small mut">Hidden: {row.moderated_reason}</p>}
          </div>
        </div>
      </section>
      <ProfileView p={p} today={String(today ?? "")} initialTab={sp.tab ?? "overview"} admin={{ itemControl, reviewControl }} />
    </Shell>
  );
}
