import { cookies } from "next/headers";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { setTheme } from "./actions";

const THEMES: [string, string, string][] = [["light", "Light", "Bright background"], ["dark", "Dark", "Easier on the eyes at load-out"], ["system", "System", "Follow this device"]];

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const theme = (await cookies()).get("theme")?.value ?? "system";
  const org = s.memberships[0]?.orgs;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/settings" title="Settings">
      <div className="head"><div><h1>Settings</h1><p className="sub">Preferences for {s.profile?.full_name}. They apply on this device.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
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
          <form action="/auth/signout" method="post" style={{ marginTop: 10 }}><button className="btn">Sign out</button></form>
          <p className="small mut" style={{ marginTop: 14 }}>Closing an account is handled by the pilot team during the pilot. Ask the pilot team to remove an account.</p>
        </div>
      </div>
    </Shell>
  );
}
