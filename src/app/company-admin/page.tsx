import { notFound } from "next/navigation";
import Shell, { fmtDate } from "@/app/Shell";
import Flash from "@/app/Flash";
import BrandingEditor from "@/app/team/BrandingEditor";
import { requireUser } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { loadBrandingSettings } from "@/lib/branding-settings";
import { saveSigninLink } from "./actions";
import { SITE_URL } from "@/lib/env";

// Company Admin panel (switch company_admin): for every admin of a company on a paid plan. Phase 1: the company's
// branding (logo, color, slogan) and its own branded sign-in link, plus the panel's activity log.
type Org = { org_id: string; name: string; kind: string };
type Link = { slug: string | null; enabled: boolean; suggested: string; branding_on: boolean };
type LogRow = { at: string; who: string | null; action: string; detail: string | null };
const ACTION: Record<string, string> = { "signin_link.on": "Turned the sign-in link on", "signin_link.off": "Turned the sign-in link off" };

export default async function CompanyAdmin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (!featureOn("company_admin")) notFound();
  const sp = await searchParams;
  const s = await requireUser();
  const { data } = await s.supabase.rpc("company_admin_orgs");
  const orgs = (Array.isArray(data) ? data : []) as Org[];
  const shell = (b: React.ReactNode) => <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/company-admin" title="Company Admin">{b}</Shell>;
  if (!orgs.length) return shell(<><div className="head"><div><h1>Company Admin</h1></div></div>
    <div className="empty">The Company Admin panel is for admins of companies on a paid plan. Choose a plan under Plans &amp; Billing to get it.</div></>);
  const [branding, links, logs] = await Promise.all([
    featureOn("company_branding") ? loadBrandingSettings(s.supabase, orgs.map((o) => o.org_id)) : Promise.resolve(null),
    Promise.all(orgs.map((o) => s.supabase.rpc("company_signin_get", { p_org: o.org_id }))),
    Promise.all(orgs.map((o) => s.supabase.rpc("company_admin_log_list", { p_org: o.org_id }))),
  ]);
  const origin = SITE_URL;
  return shell(<>
    <div className="head"><div><h1>Company Admin</h1><p className="sub">Your company&apos;s own admin panel. More tools (people, announcements, activity) are coming here.</p></div></div>
    <Flash msg={sp.msg} err={sp.err} />
    {branding && <BrandingEditor orgs={orgs} rows={branding.rows} status={branding.status} themesAvailable={branding.themesAvailable} back="company-admin" />}
    <section className="box sec" id="signin" data-testid="signin-link">
      <div className="bh"><h2>Your sign-in link</h2></div>
      <p className="small mut">Give your team a sign-in page with your logo, color and name, and &quot;Powered by MyAVSpace&quot;. While it&apos;s on, anyone with the link can see your company name, slogan and logo there.</p>
      {orgs.map((o, i) => {
        const l = (links[i].data ?? null) as Link | null;
        const slug = l?.slug ?? l?.suggested ?? "";
        return <form key={o.org_id} action={saveSigninLink} className="form" style={{ marginBottom: 14 }} data-testid="signin-form">
          <input type="hidden" name="org" value={o.org_id} />
          {orgs.length > 1 && <h3>{o.name}</h3>}
          <label className="f">Link name<span className="row" style={{ gap: 4, alignItems: "center" }}><span className="small mut">{origin.replace(/^https?:\/\//, "")}/login/</span>
            <input name="slug" defaultValue={slug} required minLength={3} maxLength={40} pattern="[a-z0-9](?:[a-z0-9\-]{1,38})[a-z0-9]" data-testid="signin-slug" /></span></label>
          <label className="row small" style={{ gap: 6 }}><input type="checkbox" name="enabled" value="1" defaultChecked={!!l?.enabled} style={{ width: "auto" }} data-testid="signin-enabled" /> Sign-in link is on</label>
          {l?.enabled && l.slug && <p className="small">Your link: <a href={`/login/${l.slug}`} target="_blank" rel="noreferrer" data-testid="signin-open">{origin}/login/{l.slug}</a></p>}
          {l && !l.branding_on && <p className="small mut">Company branding is switched off for now, so the page shows your company name only.</p>}
          <button className="btn pri sm" data-testid="signin-save">Save sign-in link</button>
        </form>;
      })}
    </section>
    <section className="box sec"><details><summary><b>Activity</b></summary>
      {orgs.map((o, i) => { const rows = (logs[i].data ?? []) as LogRow[]; return <div key={o.org_id}>{orgs.length > 1 && <h3>{o.name}</h3>}
        {rows.length ? <ul className="small">{rows.map((r, n) => <li key={n}>{fmtDate(r.at.slice(0, 10))} · {r.who ?? "Someone"} · {ACTION[r.action] ?? r.action}{r.detail ? ` (${r.detail})` : ""}</li>)}</ul>
          : <p className="small mut">No changes yet.</p>}</div>; })}
    </details></section>
  </>);
}
