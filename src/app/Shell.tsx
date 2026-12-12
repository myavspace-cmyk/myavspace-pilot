import AdminIdle from "./AdminIdle";
import AdminNav from "./admin/AdminNav";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Membership } from "@/lib/session";
import Bell from "@/app/Bell";
import MobileMenu from "@/app/MobileMenu";
import { createClient } from "@/lib/supabase/server";
import SiteBanner from "./SiteBanner";
import "./fx.css";
import "./pd.css";
import { cookies } from "next/headers";
import { WS_COOKIE, workspaceChoices } from "@/lib/workspace";
import { setWorkspace } from "./workspace/actions";
import { accentCss, resolveAccent } from "@/lib/contrast";

// Icons copied from the demo's ICON set.
const ICON: Record<string, string> = {
  productions: '<path d="M3 10h18v10H3z"/><path d="M3 10l2-6 16 0-2 6M8 4l-2 6M13 4l-2 6M18 4l-2 6"/>',
  schedule: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>',
  crew: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 3-5 6-5s6 2 6 5M16 5a3 3 0 010 6M18 15c2 1 3 3 3 5"/>',
  team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 010 6.8M18 14.8c1.7.8 2.9 2.5 3.5 5.2"/>',
  profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-7 8-7s8 3 8 7"/>',
  dashboard: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  bulletin: '<path d="M4 4h16v12H8l-4 4z"/><path d="M8 9h8M8 12h5"/>',
  tasks: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/>',
  classes: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/>',
  jobs: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2"/>',
  bell: '<path d="M6 8a6 6 0 1112 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 004 0"/>',
  gigs: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 012-2h2a2 2 0 012 2v2M3 13h18"/>',
  find: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  suggest: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 00-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0012 3z"/>',
  plans: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
  warehouse: '<path d="M3 9l9-5 9 5v11H3z"/><path d="M7 20v-7h10v7M7 16h10"/>',
  rentals: '<path d="M2 7h12v9H2z"/><path d="M14 10h4l3 3v3h-7"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  invoices: '<path d="M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
};
const Svg = ({ k }: { k: string }) => <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICON[k] }} />;
const COLORS = ["#e5322d", "#2f5bea", "#0f7d53", "#a44b06", "#7a3fd1", "#0e7490"];
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
export function Avatar({ name }: { name: string }) {
  const c = COLORS[[...name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % COLORS.length];
  return <span className="av" style={{ background: c }}>{initials(name) || "?"}</span>;
}

const KIND: Record<string, string> = { planner: "Event Planner", production: "Production Company", labor: "Labor Provider" };

// fx: the page is shown to a freelancer-only account (showFreelancerHome), so <main> gets the scoped brand styles in fx.css.
// Purely visual: nothing about data, navigation or permissions depends on it.
// pd: the viewer is production company staff (isProductionMember), so <main> gets the production styles in pd.css, which
// keep the company's own colors. Visual only, like fx.
export default async function Shell({ name, memberships, isFreelancer, active, title, children, fx, pd }: {
  name: string; memberships: Membership[]; isFreelancer: boolean; active: string; title?: string; children: ReactNode; fx?: boolean; pd?: boolean;
}) {
  const isAdmin = memberships.some((m) => m.role === "admin");
  const org = memberships[0]?.orgs;
  const typeL = org ? `${org.name} · ${KIND[org.kind]}` : "Freelancer";
  // Job title from the profile; if blank, the role in the active workspace.
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  const [{ data: me }, { data: pref }, { data: adminRows }, { data: offData }, { data: notices }] = user ? await Promise.all([
    sb.from("profiles").select("role_title").eq("id", user.id).maybeSingle(),
    sb.from("user_positions").select("av_positions(acronym, title)").eq("user_id", user.id).eq("is_preferred", true).is("removed_at", null).maybeSingle(),
    sb.rpc("my_admin"),
    sb.rpc("my_features_off"),
    sb.rpc("content_live", { p_kinds: ["banner", "announcement"] }),
  ]) : [{ data: null }, { data: null }, { data: null }, { data: null }, { data: null }];
  // Features switched off for this member (MAVS Admin > Feature Management) drop out of the menu.
  const off = new Set((offData as string[] | null) ?? []);
  const FEATURE_OF: Record<string, string> = { "/gigs": "gigs", "/jobs": "jobs", "/classes": "classes", "/bulletin": "bulletin", "/rentals": "rentals", "/warehouse": "warehouse",
    "/find-av": "find_av", "/requests": "find_av", "/quiz": "quiz", "/evaluations": "evaluations", "/suggest": "suggestions" };
  // MAVS Admin menu items follow the admin's permissions (the admin area itself re-checks everything on each request).
  const adm = ((adminRows as { role: string; permissions: string[] }[] | null) ?? [])[0];
  const inAdmin = !!adm && active.startsWith("/admin");
  // Warehouse shows for production office staff (not in-house technicians).
  const prodOrg = memberships.find((m) => m.orgs.kind === "production")?.org_id;
  const { data: seesGear } = user && prodOrg ? await sb.rpc("sees_gear", { p_org: prodOrg }) : { data: false };
  // In-house technicians (on their company's own staff roster) see only their own work: office-only items are hidden.
  // Pages enforce access anyway; this keeps the menu honest. If the check fails, the menu is unchanged (as today).
  const { data: techData } = user && org && isFreelancer ? await sb.rpc("is_inhouse_tech", { p_org: memberships[0].org_id }) : { data: false };
  const tech = techData === true;
  // Custom accent (feature "brand_overrides", off by default; fail-closed). Never on admin pages. The company color comes
  // only from the active workspace (memberships[0]); CSS is built from derived #RRGGBB values only.
  let accentStyle: string | null = null;
  if (user && !active.startsWith("/admin")) {
    const bo = await sb.rpc("feature_on", { p_key: "brand_overrides" });
    if (!bo.error && bo.data === true) {
      const orgId = memberships[0]?.org_id;
      const [meQ, oQ] = await Promise.all([
        sb.from("profiles").select("accent_source, accent_color").eq("id", user.id).maybeSingle(),
        orgId ? sb.from("orgs").select("accent_color").eq("id", orgId).maybeSingle() : Promise.resolve({ data: null, error: null }),
      ]);
      const me = (meQ.error ? null : meQ.data) as { accent_source?: string; accent_color?: string | null } | null;
      const hex = resolveAccent({ on: true, source: me?.accent_source, personal: me?.accent_color, company: oQ.error ? null : (oQ.data as { accent_color?: string | null } | null)?.accent_color });
      accentStyle = hex ? accentCss(hex) : null;
    }
  }
  // Workspace switcher (feature "workspaces", off by default; fail-closed: any error hides it).
  const wsOn = user ? await sb.rpc("feature_on", { p_key: "workspaces" }) : { data: false, error: null };
  let wsChoices: { value: string; label: string }[] = []; let wsCurrent = "";
  if (user && !wsOn.error && wsOn.data === true) {
    const [{ data: allMem }, { data: rost }] = await Promise.all([
      sb.from("memberships").select("org_id, orgs(name)").eq("user_id", user.id),
      sb.from("labor_roster").select("labor_org").eq("user_id", user.id).eq("staff", false).limit(1),
    ]);
    wsChoices = workspaceChoices(((allMem ?? []) as unknown as { org_id: string; orgs: { name: string } }[]), (rost ?? []).length > 0);
    const raw = (await cookies()).get(WS_COOKIE)?.value ?? "";
    const v = raw.startsWith(`${user.id}:`) ? raw.slice(user.id.length + 1) : "";
    wsCurrent = wsChoices.some((c) => c.value === v) ? v : !org ? "personal" : memberships[0]?.org_id ?? "";
  }
  const OFFICE_ONLY = new Set(["/requests", "/crew", "/find", "/find-av", "/billing", "/evaluations", "/warehouse", "/rentals"]);
  // Preferred master position first ("A2 — Audio Technician"), then the free-text title, then the workspace role.
  const pp = (pref as { av_positions: { acronym: string; title: string } | null } | null)?.av_positions;
  const prefLabel = pp ? (pp.acronym.toLowerCase() === pp.title.toLowerCase() ? pp.title : `${pp.acronym} — ${pp.title}`) : null;
  const jobTitle = prefLabel || me?.role_title?.trim() || (org ? KIND[org.kind] : "Freelancer");
  const kind = org?.kind;
  const free = !org;
  // Menu order follows the demo. Each item shows only for the roles that have it.
  const tabs: [string, string, string, boolean][] = [
    ["/notifications", "Notifications", "bell", true],
    ["/", "Home", "dashboard", true],
    ["/messages", "Messages", "bulletin", true],
    // Grouped in one outlined box in the desktop sidebar (see GROUP below).
    ["/bulletin", "Bulletin", "bulletin", kind !== "planner"],
    ["/tasks", "Tasks", "tasks", kind !== "planner"],
    ["/classes", "Classes", "classes", kind !== "planner"],
    ["/gigs", "Gigs", "gigs", free || kind === "labor"],
    ["/jobs", "Jobs", "jobs", kind !== "planner"],
    ["/schedule", free || tech ? "My Schedule" : kind === "labor" ? "Crew Schedule" : "Show Schedule", "schedule", true],
    ["/invoices", "Invoices", "invoices", free],
    ["/history", "History", "history", true],
    ["/find-av", "Find AV Services", "find", kind === "planner"],
    ["/requests", "Quote requests", "invoices", kind === "planner" || kind === "production"],
    ["/crew", kind === "labor" ? "Crew Roster" : "Staff Roster", "crew", kind === "labor" || kind === "production"],
    ["/find", "Find freelancers", "find", kind === "labor" || kind === "production"],
    ["/warehouse", "Warehouse", "warehouse", !!seesGear],
    ["/rentals", "Rentals", "rentals", !!seesGear],
    ["/billing", "Billing", "invoices", !free],
    ["/team", "Team & invites", "team", isAdmin],
    ["/admin", "MAVS Admin", "settings", !!adm],
    ["/quiz", "Skills quiz", "classes", kind !== "planner"],
    ["/evaluations", "Evaluations", "classes", kind === "production"],
    ["/suggest", "Suggest a Change", "suggest", true],
    ["/help", "Help", "suggest", true],
    ["/support", "Support", "bell", true],
    ["/profile", "Profile", "profile", true],
    ["/plans", "Plans & Billing", "plans", true],
    ["/settings", "Settings", "settings", true],
  ];
  const shown = tabs.filter((t) => t[3] && !(FEATURE_OF[t[0]] && off.has(FEATURE_OF[t[0]])) && !(tech && OFFICE_ONLY.has(t[0])));
  const GROUP = ["/bulletin", "/tasks", "/classes", "/gigs", "/jobs"];
  const grouped = shown.filter((t) => GROUP.includes(t[0]));
  const mi = ([href, label, icon]: [string, string, string, boolean]) => ({ href, label, icon: ICON[icon] });
  const link = ([href, label, icon]: [string, string, string, boolean]) => (
    <Link key={href} href={href} className={active === href || (href === "/admin" && active.startsWith("/admin")) ? "on" : ""} aria-current={active === href ? "page" : undefined}><Svg k={icon} />{label}</Link>
  );
  return (
    <div className="app" data-accent={accentStyle ? "" : undefined}>
      {accentStyle && <style data-testid="accent-css" dangerouslySetInnerHTML={{ __html: accentStyle }} />}
      <aside className="side">
        <div className="logo"><i></i>MyAVSpace <small>Pilot</small></div>
        <nav className="nav">
          {shown.map((t) => {
            if (grouped.length > 1 && GROUP.includes(t[0])) {
              return t[0] === grouped[0][0] ? <div key="grp" className="nav-grp" role="group" aria-label="Work shortcuts" data-testid="nav-grp">{grouped.map(link)}</div> : null;
            }
            return link(t);
          })}
        </nav>
        {wsChoices.length > 1 && (
          <form action={setWorkspace} className="ws-switch" data-testid="ws-switch">
            <label className="small" htmlFor="ws-select">Working as</label>
            <select id="ws-select" name="ws" defaultValue={wsCurrent}>{wsChoices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
            <button className="btn sm">Switch</button>
          </form>)}
        <div className="side-user"><Avatar name={name} /><div style={{ minWidth: 0 }}><b>{name}</b><span>{typeL}</span></div></div>
        <div className="foot">Pilot. Every company, person and show is fictional. Billing is off.
          <form action="/auth/signout" method="post"><button className="so" style={{ marginTop: 10 }}>Sign out</button></form>
        </div>
      </aside>
      <div>
        <header className="top">
          <div className="logo mlogo"><i></i>MyAVSpace</div>
          {title && <span className="ptitle">{title}</span>}
          <div className="who"><Bell /><Avatar name={name} /><span className="nm" data-testid="who-name"><b>{name}</b><small data-testid="who-title">{jobTitle}</small></span>
            <form action="/auth/signout" method="post"><button className="so">Sign out</button></form>
          </div>
          <MobileMenu active={active} name={name} role={jobTitle} barLabel={free ? "Technician Menu" : "Shortcuts"} avatar={<Avatar name={name} />}
            top={shown.filter((t) => t[0] === "/notifications" || t[0] === "/").map(mi)}
            group={grouped.map(mi)}
            rest={shown.filter((t) => t[0] !== "/notifications" && t[0] !== "/" && !GROUP.includes(t[0])).map(mi)} />
        </header>
        {active === "/" && <div className="wm-anchor"><span className="wm" aria-hidden="true" data-testid="watermark" /></div>}
        {!inAdmin && <SiteBanner items={(notices ?? []) as { id: string; kind: string; title: string; body: string | null; link_url: string | null; link_label: string | null }[]} />}
        <main className={inAdmin ? undefined : fx ? "fx" : pd ? "pd" : undefined}>{inAdmin ? <div className="adm-layout"><AdminNav active={active} perms={adm!.permissions} isSuper={adm!.role === "super_admin"} /><div className="adm-main">{children}</div></div> : children}</main>
        {inAdmin && <AdminIdle />}
      </div>
    </div>
  );
}

export const fmtDate = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
export const fmtTime = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
export const money = (n: number | string) => Number(n).toLocaleString("en-US", { style: "currency", currency: "USD" });
const CHIP: Record<string, string> = { approved: "green", confirmed: "green", filled: "green", sent: "amber", routed: "blue", staffing: "blue", quoted: "amber", declined: "red", draft: "" };
export function Chip({ s, label, testid }: { s: string; label?: string; testid?: string }) {
  return <span className={`chip ${CHIP[s] ?? ""}`} data-testid={testid} style={{ textTransform: "capitalize" }}>{label ?? s}</span>;
}
