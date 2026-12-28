import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { cookies } from "next/headers";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import PwaInstall from "@/app/PwaInstall";
import { requireUser } from "@/lib/session";
import { setAdPersonalization, setMessagePrefs, setTheme } from "./actions";

const THEMES: [string, string, string][] = [["light", "Light", "Bright background"], ["dark", "Dark", "Easier on the eyes at load-out"], ["system", "System", "Follow this device"]];

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const theme = (await cookies()).get("theme")?.value ?? "system";
  const org = s.memberships[0]?.orgs;
  const { data: adPref } = await s.supabase.from("profiles").select("ad_personalization").eq("id", s.user.id).maybeSingle();
  const { data: cp } = await s.supabase.rpc("my_comm_prefs");
  const prefs = { marketing_in_app: true, marketing_email: false, email_reminders: true, ...(cp ?? {}) } as { marketing_in_app: boolean; marketing_email: boolean; email_reminders: boolean };
  const personal = (adPref as { ad_personalization?: boolean } | null)?.ad_personalization !== false;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/settings" title="Settings">
      <div className="head"><div><h1>Settings</h1><p className="sub">Preferences for {s.profile?.full_name}. They apply on this device.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <section className="box sec"><div className="bh"><h2>Phone app</h2></div>
        <p className="small mut">Install MyAVSpace on your phone or device for quick access.</p><PwaInstall />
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
