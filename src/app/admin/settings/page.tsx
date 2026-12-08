import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { saveBrand, saveDefaults, saveMarkets, saveRegistration } from "./actions";

// Platform Settings: contact details, markets, registration and defaults. Every save is recorded in the admin log
// and asks you to confirm it's you if you signed in more than 10 minutes ago.
type S = Record<string, string> & { pilot_today: string };
const TYPES: [string, string][] = [["freelancer", "Freelance technicians"], ["planner", "Event planners"], ["production", "AV production companies"], ["labor", "Labor / crew companies"]];
const ZONES: [string, string][] = [["America/New_York", "Eastern"], ["America/Chicago", "Central"], ["America/Denver", "Mountain"], ["America/Phoenix", "Arizona"],
  ["America/Los_Angeles", "Pacific"], ["America/Anchorage", "Alaska"], ["Pacific/Honolulu", "Hawaii"]];
const arr = (x: string | undefined) => { try { return JSON.parse(x ?? "[]") as string[]; } catch { return []; } };

export default async function PlatformSettings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data, error } = await s.supabase.rpc("admin_platform");
  const st = (data ?? {}) as S;
  const types = arr(st.registration_types);
  const open = st.registration_open !== "false";
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/settings" title="Platform Settings">
      <div className="head"><div><h1>Platform Settings</h1><p className="sub">How MyAVSpace presents itself, where it operates, who can sign up, and everyday defaults. Every change is recorded in the admin log.</p></div>
        <Link className="btn sm" href="/admin/integrations">Integrations</Link></div>
      <Flash msg={sp.msg} err={sp.err} />
      {error ? <div className="empty">Your admin role doesn&apos;t include platform settings.</div> : <>
        <form action={saveBrand} className="box sec form" id="brand" data-testid="set-brand"><h2 className="full" style={{ margin: 0 }}>Name and contact details</h2>
          <p className="small mut full" style={{ margin: 0 }}>Shown on the sign-up, help, legal and maintenance pages, and used in emails once email is connected (marketing emails must include a mailing address).</p>
          <label className="f">Platform name<input name="platform_name" required minLength={2} maxLength={60} defaultValue={st.platform_name} /></label>
          <label className="f">Tagline<input name="tagline" maxLength={120} defaultValue={st.tagline} /></label>
          <label className="f">Support email<input name="support_email" type="email" defaultValue={st.support_email} /></label>
          <label className="f">Support phone<input name="support_phone" maxLength={40} defaultValue={st.support_phone} /></label>
          <label className="f">Website<input name="website_url" placeholder="https://" defaultValue={st.website_url} /></label>
          <label className="f">Mailing address<textarea name="mailing_address" rows={2} maxLength={300} defaultValue={st.mailing_address} /></label>
          <div className="row full"><button className="btn sm pri">Save details</button></div></form>

        <form action={saveMarkets} className="box sec form" id="markets"><h2 className="full" style={{ margin: 0 }}>Markets</h2>
          <p className="small mut full" style={{ margin: 0 }}>The cities MyAVSpace serves. Use the same spelling when you target a city in Feature Management, Communications or Advertising (it matches the city on member profiles).</p>
          <label className="f full">Cities (one per line)<textarea name="markets" rows={5} defaultValue={arr(st.markets).join("\n")} placeholder={"Chicago\nNashville\nLas Vegas"} /></label>
          <div className="row full"><button className="btn sm pri">Save markets</button></div></form>

        <form action={saveRegistration} className="box sec form" id="registration" data-testid="set-registration"><h2 className="full" style={{ margin: 0 }}>Registration {open ? <span className="chip green">Open</span> : <span className="chip red">Paused</span>}</h2>
          <p className="small mut full" style={{ margin: 0 }}>Controls new sign-ups on the public sign-up page. People already invited and existing members can still sign in. Approval rules per account type are on <Link href="/admin/signups">Accounts &amp; Sign-ups</Link>.</p>
          <label className="f row small full" style={{ gap: 6 }}><input type="checkbox" name="open" value="1" defaultChecked={open} style={{ width: "auto" }} /> Accept new sign-ups</label>
          <fieldset className="sc-perms full"><legend className="small">Who can sign up</legend>
            {TYPES.map(([k, l]) => <label key={k} className="small"><input type="checkbox" name="types" value={k} defaultChecked={types.includes(k)} /> {l}</label>)}</fieldset>
          <label className="f full">Message when sign-ups are paused<input name="closed_message" maxLength={300} defaultValue={st.registration_closed_message} /></label>
          <div className="row full"><button className="btn sm pri">Save registration</button></div></form>

        <form action={saveDefaults} className="box sec form" id="defaults"><h2 className="full" style={{ margin: 0 }}>Defaults</h2>
          <label className="f">Platform time zone<select name="timezone" defaultValue={st.timezone}>{ZONES.map(([z, l]) => <option key={z} value={z}>{l} ({z})</option>)}
            {!ZONES.some(([z]) => z === st.timezone) && <option value={st.timezone}>{st.timezone}</option>}</select>
            <span className="small mut">Decides when &quot;today&quot; starts for schedules, trials, scheduled changes and reports. Today is {st.pilot_today}.</span></label>
          <label className="f">Messages need a second admin above<input name="comm_threshold" type="number" min={2} max={10000} defaultValue={st.comm_approval_threshold} /><span className="small mut">recipients (Communications)</span></label>
          <label className="f row small" style={{ gap: 6 }}><input type="checkbox" name="early_checkin" value="1" defaultChecked={st.allow_early_checkin === "true"} style={{ width: "auto" }} /> Crew can check in before their call time</label>
          <label className="f row small" style={{ gap: 6 }}><input type="checkbox" name="early_hours" value="1" defaultChecked={st.allow_early_hours === "true"} style={{ width: "auto" }} /> Hours can start before the call time</label>
          <div className="row full"><button className="btn sm pri">Save defaults</button></div></form>

        <section className="box sec"><h2 style={{ marginTop: 0 }}>Other settings</h2>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            <li>Feature switches and maintenance mode: <Link href="/admin/features">Feature Management</Link></li>
            <li>Admin MFA, admins and roles: <Link href="/admin/security">Security Center</Link> (Super Admin){st.admin_mfa_required === "true" ? "" : ". MFA for admins is not required yet."}</li>
            <li>Plans, prices and trials: <Link href="/admin/plans">Plans</Link>; platform fees: <Link href="/admin/fees">Revenue &amp; Billing</Link></li>
            <li>Legal pages, help and announcements: <Link href="/admin/content">Content Management</Link></li>
            <li>Payment, email and text providers: <Link href="/admin/integrations">Integrations</Link></li>
          </ul></section>
      </>}
    </Shell>
  );
}
