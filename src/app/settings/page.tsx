import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { cookies } from "next/headers";
import Link from "next/link";
import type { ReferralHistory } from "@/lib/referrals";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import PwaInstall from "@/app/PwaInstall";
import { requireUser } from "@/lib/session";
import PushDevice from "./PushDevice";
import PushZone from "./PushZone";
import { sendTestPing, setAdPersonalization, setMessagePrefs, setPushPrefs } from "./actions";
import ThemePicker from "./ThemePicker";
import { appearanceFromCookie } from "@/lib/appearance";
import AutoLogoutPicker from "./AutoLogoutPicker";
import { autoLogoutCookie, effectiveChoice } from "@/lib/auto-logout";
import { userShellData } from "@/lib/shell-data";

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const theme = appearanceFromCookie((await cookies()).get("theme")?.value);
  // MAVS administrators can't turn auto logout off (same lookup the app shell makes, shared within this request).
  const offAllowed = !(((await userShellData(s.supabase, s.user.id)).adminRows as unknown[] | null) ?? []).length;
  const autoLogout = effectiveChoice((await cookies()).get(autoLogoutCookie(s.user.id))?.value, offAllowed);
  const org = s.memberships[0]?.orgs;
  const { data: adPref } = await s.supabase.from("profiles").select("ad_personalization").eq("id", s.user.id).maybeSingle();
  const [{ data: cp }, { data: referralData }] = await Promise.all([
    s.supabase.rpc("my_comm_prefs"), s.supabase.rpc("my_referral_history"),
  ]);
  const referrals = referralData as ReferralHistory | null;
  const prefs = { marketing_in_app: true, marketing_email: false, email_reminders: true, email_off: [], work_digest: false, reminder_types: [], ...(cp ?? {}) } as {
    marketing_in_app: boolean; marketing_email: boolean; email_reminders: boolean; email_off: string[]; work_digest: boolean; reminder_types: { key: string; label: string }[] };
  const { data: pp } = await s.supabase.rpc("my_push_prefs");
  const push = { level: "urgent", quiet_on: true, quiet_start: "22:00", quiet_end: "07:00", urgent_in_quiet: true, tz: "America/New_York", devices: 0, service_on: false, ...(pp ?? {}) } as
    { level: string; quiet_on: boolean; quiet_start: string; quiet_end: string; urgent_in_quiet: boolean; tz: string; devices: number; service_on: boolean };
  const personal = (adPref as { ad_personalization?: boolean } | null)?.ad_personalization !== false;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/settings" title="Settings">
      <div className="head"><div><h1>Settings</h1><p className="sub">Preferences for {s.profile?.full_name}. They apply on this device.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {referrals && (referrals.eligible || referrals.count > 0) && <section className="box sec" id="referrals">
        <div className="bh"><h2>Referral history</h2></div>
        <p><b>{referrals.count}</b> {referrals.count === 1 ? "person" : "people"} joined MyAVSpace through your link.</p>
        {referrals.people.length === 0 ? <p className="small mut">Your referred members will appear here after they sign up through your link.</p>
          : <ul>{referrals.people.map((person) => <li key={person.id} style={{ marginBottom: 8 }}>
            <Link href={`/messages/referrals/${person.id}`}>{person.name}</Link>{" · "}
            <Link href={`/messages/referrals/${person.id}`}>Send message</Link>
          </li>)}</ul>}
      </section>}
      <section className="box sec"><div className="bh"><h2>Phone app</h2></div>
        <p className="small mut">Install MyAVSpace on your phone or device for quick access.</p><PwaInstall />
      </section>
      <section className="box sec"><div className="bh"><h2>External AI connections</h2></div>
        <p className="small mut">Connect your own AI assistant with an active paid plan when connections are available.</p>
        <a className="btn" href="/settings/agent-connections">Manage AI connections</a>
      </section>
      <div className="grid g2">
        <ThemePicker initial={theme} />
        <AutoLogoutPicker initial={autoLogout} uid={s.user.id} offAllowed={offAllowed} />
        <div className="box" style={{ alignSelf: "start" }}>
          <div className="bh"><h2>Account</h2></div>
          <div className="kv small">
            <span className="mut">Signed in as</span><span>{s.user.email}</span>
            <span className="mut">Workspace</span><span>{org ? org.name : "Freelancer"}</span>
          </div>
          <p className="small mut" style={{ marginTop: 10 }}>Edit your name, phone and skills on your <Link href="/profile">profile</Link>. Company members and invites are under {org ? <Link href="/team">Team &amp; invites</Link> : "your company's Team page"}.</p>
          <p style={{ marginTop: 10 }}><Link className="btn" href="/reset-password">Change password</Link></p>
          <form action="/auth/signout" method="post" style={{ marginTop: 10 }}><button className="btn">Sign out</button></form>
          <p className="small mut" style={{ marginTop: 14 }}>Closing an account is handled by the pilot team during the pilot. Ask the pilot team to remove an account.</p>
        </div>
        <form action={setMessagePrefs} className="box" id="messages" style={{ alignSelf: "start" }} data-testid="msg-prefs">
          <div className="bh"><h2>Email &amp; notifications</h2></div>
          <p className="small" style={{ marginTop: 0 }}><b>Always on:</b> sign-in and security emails, plus emails about your own work: quotes, staffing requests, booking offers and confirmations, call time and schedule changes, cancellations, invoices and account notices. They only say what happened and link back here; details stay in the app.</p>
          <p className="small" style={{ margin: "10px 0 4px" }}><b>Updates about other people&apos;s actions</b> (crew replies, hours, applications, class sign-ups, new sign-ups):</p>
          {([["0", "Email each one as it happens"], ["1", "One summary email each morning"]] as const).map(([v, l]) => (
            <label key={v} className="row small" style={{ gap: 8, marginTop: 6, alignItems: "flex-start", flexWrap: "nowrap" }}>
              <input type="radio" name="digest" value={v} defaultChecked={prefs.work_digest === (v === "1")} style={{ width: "auto", flex: "none" }} data-testid={`pref-digest-${v}`} />
              <span>{l}</span>
            </label>))}
          <p className="small mut" style={{ margin: "4px 0 0" }}>Offers, schedule changes, cancellations and invoices always come right away.</p>
          <p className="small" style={{ margin: "12px 0 4px" }}><b>Your choice:</b></p>
          <label className="row small" style={{ gap: 8, marginTop: 6, alignItems: "flex-start", flexWrap: "nowrap" }}><input type="checkbox" name="reminders" value="1" defaultChecked={prefs.email_reminders} style={{ width: "auto", flex: "none" }} data-testid="pref-reminders" /> <span>Reminders by email</span></label>
          {prefs.reminder_types.length > 0 && <div style={{ marginLeft: 24 }}>
            {prefs.reminder_types.map((t) => (
              <label key={t.key} className="row small" style={{ gap: 8, marginTop: 6, alignItems: "flex-start", flexWrap: "nowrap" }}>
                <input type="checkbox" name="reminder_type" value={t.key} defaultChecked={!prefs.email_off.includes(t.key)} style={{ width: "auto", flex: "none" }} data-testid={`pref-rem-${t.key}`} />
                <span>{t.label}</span>
              </label>))}
            <input type="hidden" name="reminder_types_shown" value={prefs.reminder_types.map((t) => t.key).join(",")} />
          </div>}
          <label className="row small" style={{ gap: 8, marginTop: 6, alignItems: "flex-start", flexWrap: "nowrap" }}><input type="checkbox" name="email" value="1" defaultChecked={prefs.marketing_email} style={{ width: "auto", flex: "none" }} data-testid="pref-announcements" /> <span>News, announcements and offers by email</span></label>
          <label className="row small" style={{ gap: 8, marginTop: 6, alignItems: "flex-start", flexWrap: "nowrap" }}><input type="checkbox" name="in_app" value="1" defaultChecked={prefs.marketing_in_app} style={{ width: "auto", flex: "none" }} /> <span>News, announcements and offers in the app</span></label>
          <button className="btn" style={{ marginTop: 10 }}>Save choices</button>
          <p className="small mut"><Link href="/messages">See your messages</Link></p>
        </form>
        <section className="box" id="alerts" style={{ alignSelf: "start" }} data-testid="push-prefs">
          <div className="bh"><h2>Phone alerts</h2></div>
          <p className="small" style={{ marginTop: 0 }}>A ping on your phone, like a text, for the notifications you choose. Alerts only say what happened; details stay in the app. Free, no phone number needed.</p>
          <PushDevice serviceOn={push.service_on} />
          <form action={setPushPrefs} style={{ marginTop: 12 }}>
            <p className="small" style={{ margin: "0 0 4px" }}><b>Ping me for:</b></p>
            {([["urgent", "Urgent only", "Call-time and schedule changes, cancellations, new booking offers, check-in reminders, crew dropping out"],
               ["work", "Urgent + work updates", "Also quotes, staffing requests, crew replies, hours, invoices, rentals, tasks and messages"],
               ["all", "Everything", "Every in-app notification"]] as const).map(([v, l, d]) => (
              <label key={v} className="row small" style={{ gap: 8, marginTop: 4, alignItems: "flex-start" }}>
                <input type="radio" name="level" value={v} defaultChecked={push.level === v} style={{ width: "auto" }} data-testid={`push-level-${v}`} />
                <span><b>{l}</b><span className="mut"> · {d}</span></span>
              </label>))}
            <p className="small" style={{ margin: "12px 0 4px" }}><b>Quiet hours</b></p>
            <label className="row small" style={{ gap: 8 }}><input type="checkbox" name="quiet_on" value="1" defaultChecked={push.quiet_on} style={{ width: "auto" }} data-testid="push-quiet" /> Hold pings during quiet hours</label>
            <div className="row small" style={{ gap: 8, marginTop: 6, flexWrap: "wrap" }}>
              <label>From <input type="time" name="quiet_start" defaultValue={push.quiet_start} required style={{ width: "auto" }} /></label>
              <label>to <input type="time" name="quiet_end" defaultValue={push.quiet_end} required style={{ width: "auto" }} /></label>
            </div>
            <label className="row small" style={{ gap: 8, marginTop: 6 }}><input type="checkbox" name="urgent_in_quiet" value="1" defaultChecked={push.urgent_in_quiet} style={{ width: "auto" }} data-testid="push-urgent-quiet" /> Let urgent pings through during quiet hours</label>
            <PushZone saved={push.tz} />
            <p className="small mut" style={{ marginTop: 4 }}>Held pings arrive when quiet hours end. Your phone&apos;s silent mode and Do Not Disturb still apply.</p>
            <button className="btn" style={{ marginTop: 8 }} data-testid="push-save">Save alert choices</button>
          </form>
          {push.devices > 0 && <form action={sendTestPing} style={{ marginTop: 8 }}><button className="btn" data-testid="push-test">Send me a test ping</button>
            <span className="small mut"> {push.devices} device{push.devices === 1 ? "" : "s"} with alerts on</span></form>}
        </section>
        <form action={setAdPersonalization} className="box" style={{ alignSelf: "start" }} data-testid="ad-pref">
          <div className="bh"><h2>Sponsored messages</h2></div>
          <p className="small" style={{ marginTop: 0 }}>Free plans show a few clearly labelled sponsored messages from AV-industry companies. Paid plans never show them.</p>
          <p className="small mut">They can be matched to your account type, plan, positions, city and company services. MyAVSpace never uses your messages, pay, health, age or other sensitive details, and advertisers never get your personal information.</p>
          <input type="hidden" name="on" value={personal ? "0" : "1"} />
          <p className="small"><b>Matching to my profile: {personal ? "On" : "Off"}</b></p>
          <button className="btn">{personal ? "Turn matching off" : "Turn matching on"}</button>
        </form>
      </div>
    </Shell>
  );
}
