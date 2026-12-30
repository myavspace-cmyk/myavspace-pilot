import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { cookies } from "next/headers";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import PwaInstall from "@/app/PwaInstall";
import { requireUser } from "@/lib/session";
import PushDevice from "./PushDevice";
import PushZone from "./PushZone";
import { sendTestPing, setAdPersonalization, setMessagePrefs, setPushPrefs, setTheme } from "./actions";

const THEMES: [string, string, string][] = [["light", "Light", "Bright background"], ["dark", "Dark", "Easier on the eyes at load-out"], ["system", "System", "Follow this device"]];

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const theme = (await cookies()).get("theme")?.value ?? "system";
  const org = s.memberships[0]?.orgs;
  const { data: adPref } = await s.supabase.from("profiles").select("ad_personalization").eq("id", s.user.id).maybeSingle();
  const { data: cp } = await s.supabase.rpc("my_comm_prefs");
  const prefs = { marketing_in_app: true, marketing_email: false, email_reminders: true, ...(cp ?? {}) } as { marketing_in_app: boolean; marketing_email: boolean; email_reminders: boolean };
  const { data: pp } = await s.supabase.rpc("my_push_prefs");
  const push = { level: "urgent", quiet_on: true, quiet_start: "22:00", quiet_end: "07:00", urgent_in_quiet: true, tz: "America/New_York", devices: 0, service_on: false, ...(pp ?? {}) } as
    { level: string; quiet_on: boolean; quiet_start: string; quiet_end: string; urgent_in_quiet: boolean; tz: string; devices: number; service_on: boolean };
  const personal = (adPref as { ad_personalization?: boolean } | null)?.ad_personalization !== false;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/settings" title="Settings">
      <div className="head"><div><h1>Settings</h1><p className="sub">Preferences for {s.profile?.full_name}. They apply on this device.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <section className="box sec"><div className="bh"><h2>Phone app</h2></div>
        <p className="small mut">Install MyAVSpace on your phone or device for quick access.</p><PwaInstall />
      </section>
      <section className="box sec"><div className="bh"><h2>External AI connections</h2></div>
        <p className="small mut">Connect your own AI assistant with an active paid plan when connections are available.</p>
        <a className="btn" href="/settings/agent-connections">Manage AI connections</a>
      </section>
      <div className="grid g2">
        <form action={setTheme} className="box" id="prefs-appearance">
          <div className="bh"><h2>Appearance</h2></div>
          <div className="list">{THEMES.map(([k, l, d]) => (
            <label key={k} className="hrow" style={{ cursor: "pointer" }}>
              <span className="row"><input type="radio" name="theme" value={k} defaultChecked={theme === k} style={{ width: "auto" }} data-testid={`theme-${k}`} /><span><b>{l}</b><div className="small mut">{d}</div></span></span>
            </label>
          ))}</div>
          <button className="btn pri" style={{ marginTop: 10 }} data-testid="save-theme">Save theme</button>
        </form>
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
          <p className="small" style={{ margin: "10px 0 4px" }}><b>Your choice:</b></p>
          <label className="row small" style={{ gap: 8 }}><input type="checkbox" name="reminders" value="1" defaultChecked={prefs.email_reminders} style={{ width: "auto" }} data-testid="pref-reminders" /> Reminders by email (call tomorrow, check-in due, invoice needed, show recap ready)</label>
          <label className="row small" style={{ gap: 8, marginTop: 6 }}><input type="checkbox" name="email" value="1" defaultChecked={prefs.marketing_email} style={{ width: "auto" }} data-testid="pref-announcements" /> News, announcements and offers by email</label>
          <label className="row small" style={{ gap: 8, marginTop: 6 }}><input type="checkbox" name="in_app" value="1" defaultChecked={prefs.marketing_in_app} style={{ width: "auto" }} /> News, announcements and offers in the app</label>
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
