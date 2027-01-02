import DashboardShare from "./DashboardShare";
import { isTechnicianMenuItem, TECHNICIAN_MENU, splitTechnicianItems } from "@/lib/technician-menu";
import "./technician-menu.css";
import { shareWorkstation } from "@/lib/share-marketing";
import PushPrompt from "./PushPrompt";
import VoiceAssistant from "./VoiceAssistant";
import MeteredAssistant from "./MeteredAssistant";
import { assistantAvailable } from "@/lib/voice-assistant-provider";
import UnreadBadge from "./UnreadBadge";
import { currentWorkstation, PLATFORM_ROUTES, workstations, type Workstation } from "@/lib/workstation";
import "./person-avatar.css";
import Avatar from "./PersonAvatar";
import AdminIdle from "./AdminIdle";
import AutoLogoutHost from "./AutoLogoutHost";
import AdminNav, { adminSheetGroups } from "./admin/AdminNav";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { sessionUser, type Membership } from "@/lib/session";
import { userShellData } from "@/lib/shell-data";
import type { createClient } from "@/lib/supabase/server";
import Bell from "@/app/Bell";
import MobileMenu from "@/app/MobileMenu";
import { accountBar, barKey, phoneBarKey, customizePhoneBar, FIXED_TOP, sidebarLayout } from "@/lib/workstation-menu";
import { isStandard, itemKey, MENU_TITLE, organize, workstationList, type OItem } from "@/lib/menu-organizer";
import "./menu-organizer.css";
import SiteBanner from "./SiteBanner";
import { BrandLogo } from "./Brand";
import "./platform-logo.css";
import HeaderLogo from "./HeaderLogo";
import "./account-header.css";
import { featureOn } from "@/lib/flags";
import { brandCss, logoPath, resolveBrand, tokens, type Brand, type OrgBranding } from "@/lib/brand";
import "./fx.css";
import "./pd.css";

import { MENU_ICONS as ICON } from "@/lib/menu-icons";
import { applyMenu, DEFAULT_BOTTOM } from "@/lib/ui-customization";
import { loadUiSettings } from "@/lib/ui-settings";
import { platformNavLogoUrl } from "@/lib/platform-logo-assets";
const Svg = ({ k }: { k: string }) => <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICON[k] }} />;
export { Avatar };

const KIND: Record<string, string> = { planner: "Event Planner", production: "Production Company", labor: "Labor Provider" };

// fx: the page is shown to a freelancer-only account (showFreelancerHome), so <main> gets the scoped brand styles in fx.css.
// Purely visual: nothing about data, navigation or permissions depends on it.
// pd: the viewer is production company staff (isProductionMember), so <main> gets the production styles in pd.css, which
// keep the company's own colors. Visual only, like fx.
export default async function Shell({ name, memberships, isFreelancer, active, children, fx, pd }: {
  name: string; memberships: Membership[]; isFreelancer: boolean; active: string;
  /** The page's name. Not shown in the header (owner, 2026-12-31): each page has its own heading. */ title?: string; children: ReactNode; fx?: boolean; pd?: boolean;
}) {
  const isAdmin = memberships.some((m) => m.role === "admin");
  const org = memberships[0]?.orgs;
  // Job title from the profile; if blank, the role in the active workspace.
  // One shared sign-in lookup per request (src/lib/session.ts), and the shell's per-user reads started early and run
  // together (src/lib/shell-data.ts). The company-specific checks below run together in one step as well.
  const { supabase: sb, user } = await sessionUser();
  const prodOrg = memberships.find((m) => m.orgs.kind === "production")?.org_id;
  const userData = user ? userShellData(sb, user.id) : null;
  const [ud, companyAdmin, seesGearRes, techRes, brandLoaded, uiLoaded, shareDeptRes, technicianPlan] = await Promise.all([
    userData,
    // Company Admin panel (switch company_admin): admins of companies on a paid plan (checked in the database).
    isAdmin && featureOn("company_admin") && user ? sb.rpc("company_admin_orgs").then((r) => Array.isArray(r.data) && r.data.length > 0, () => false) : false,
    // Warehouse shows for production office staff (not in-house technicians).
    user && prodOrg ? sb.rpc("sees_gear", { p_org: prodOrg }) : { data: false },
    // In-house technicians (on their company's own staff roster) see only their own work: office-only items are hidden.
    user && org && isFreelancer ? sb.rpc("is_inhouse_tech", { p_org: memberships[0].org_id }) : { data: false },
    // Company branding: on admin pages it depends on the admin check, so only there does it wait for it.
    featureOn("company_branding") ? (active.startsWith("/admin") && userData
      ? userData.then((d) => loadBrand(sb, memberships, !!((d.adminRows as unknown[] | null) ?? [])[0]))
      : loadBrand(sb, memberships, false)) : null,
    user ? loadUiSettings() : null,
    active === "/" && user && !featureOn("workstations") && !isFreelancer && org?.kind === "production"
      ? sb.from("memberships").select("department").eq("user_id", user.id).eq("org_id", memberships[0].org_id).maybeSingle() : null,
    // Plan controls personal technician navigation only. Company and platform menus stay unchanged.
    user && isFreelancer && !org
      ? sb.from("sandbox_plans").select("plan, status").eq("payer", user.id).maybeSingle()
        .then(({ data, error }) => !error && data && ["active", "trial"].includes(data.status) ? String(data.plan) : null, () => null)
      : null,
  ]);
  const { me, pref, adminRows, offData, notices, aeAccess, unverified, testAs } = ud ?? {
    me: null, pref: null, adminRows: null, offData: null, notices: null, aeAccess: false, unverified: false, testAs: null };
  // Features switched off for this member (MAVS Admin > Feature Management) drop out of the menu.
  const off = new Set((offData as string[] | null) ?? []);
  const FEATURE_OF: Record<string, string> = { "/gigs": "gigs", "/jobs": "jobs", "/classes": "classes", "/bulletin": "bulletin", "/rentals": "rentals", "/warehouse": "warehouse",
    "/find-av": "find_av", "/requests": "find_av", "/quiz": "quiz", "/evaluations": "evaluations" };
  // MAVS Admin menu items follow the admin's permissions (the admin area itself re-checks everything on each request).
  const adm = ((adminRows as { role: string; permissions: string[]; state?: string }[] | null) ?? [])[0];
  const inAdmin = !!adm && active.startsWith("/admin");
  // Resolve company identity even while company branding is off. Logo and color
  // data are read only through the existing membership-checked branding switch.
  const brand: Brand = brandLoaded ?? resolveBrand(memberships, inAdmin, null);
  const { settings: ui, logoVersion, navLogoVersions } = uiLoaded ??
    { settings: (await import("@/lib/ui-customization")).DEFAULT_UI, logoVersion: 0, navLogoVersions: null };
  const platformAdmin = adm?.role === "super_admin" && adm.state === "ok";
  const showPlatformLogo = (inAdmin && platformAdmin) ||
    (memberships.length === 0 && (isFreelancer || platformAdmin));
  // Keep the decorative dashboard mark only when the header uses a company identity.
  const headerShowsPlatformLogo = showPlatformLogo || brand.kind === "platform";
  const navLogoUrl = (kind: "header" | "sidebar" | "sidebar_dark") => !showPlatformLogo ? null : navLogoVersions
    ? navLogoVersions[kind] ? platformNavLogoUrl(kind, navLogoVersions[kind]) : null
    : kind !== "sidebar_dark" && logoVersion ? `/api/platform-logo?v=${logoVersion}` : null;
  // Super Admins can preview the platform logo. Company workspaces retain company branding.
  const headerCompanyLogo = brand?.kind === "company" ? brand.logoUrl : null;
  const headerCompanyDarkLogo = brand?.kind === "company" ? brand.logoDarkUrl : null;
  const headerDarkInk = brand?.kind === "company" && brand.primary
    ? tokens(brand.primary, "light").onpri === "#000000" : false;
  const seesGear = seesGearRes.data;
  // Pages enforce access anyway; this keeps the menu honest. If the check fails, the menu is unchanged (as today).
  const tech = techRes.data === true;
  const OFFICE_ONLY = new Set(["/requests", "/crew", "/find", "/find-av", "/billing", "/evaluations", "/warehouse", "/rentals", "/data"]);
  // Preferred master position first ("A2 — Audio Technician"), then the free-text title, then the workspace role.
  const pp = (pref as { av_positions: { acronym: string; title: string } | null } | null)?.av_positions;
  const prefLabel = pp ? (pp.acronym.toLowerCase() === pp.title.toLowerCase() ? pp.title : `${pp.acronym} — ${pp.title}`) : null;
  const jobTitle = prefLabel || me?.role_title?.trim() || (org ? KIND[org.kind] : "Freelancer");
  const kind = org?.kind;
  const free = !org;
  // Menu order follows the demo. Each item shows only for the roles that have it.
  const tabs: [string, string, string, boolean][] = [
    // Notifications are on the Dashboard (DashboardNotices), not in the menus; Dashboard carries the unread badge.
    ["/", "Dashboard", "dashboard", true],
    ["/messages", "Messages", "bulletin", true],
    // Grouped in one outlined box in the desktop sidebar (see GROUP below).
    ["/bulletin", "Bulletin", "bulletin", kind !== "planner"],
    ["/tasks", "Tasks", "tasks", kind !== "planner"],
    ["/classes", "Classes", "classes", kind !== "planner"],
    ["/gigs", "Gigs", "gigs", free || kind === "labor"],
    ["/jobs", "Jobs", "jobs", kind !== "planner"],
    [kind === "production" ? "/schedule?mode=crew" : "/schedule", "Crew Schedule", "schedule", !tech && (kind === "labor" || kind === "production")],
    ["/invoices", "Invoices", "invoices", free],
    ["/find-av", "Find AV Services", "find", kind === "planner"],
    ["/requests", "Quote requests", "invoices", kind === "planner" || kind === "production"],
    ["/crew", kind === "labor" ? "Crew Roster" : "Staff Roster", "crew", kind === "labor" || kind === "production"],
    ["/find", "Find freelancers", "find", kind === "labor" || kind === "production"],
    ["/warehouse", "Warehouse", "warehouse", !!seesGear],
    ["/rentals", "Rentals", "rentals", !!seesGear],
    ["/billing", "Billing", "invoices", !free],
    ["/us-regulatory", "U.S. Regulatory", "bulletin", kind === "production" || kind === "labor"],
    ["/data", "Data", "plans", kind === "production" && featureOn("job_costing")],
    ["/team", "Team & invites", "team", isAdmin],
    ["/company-admin", "Company Admin", "settings", companyAdmin],
    ["/account-executive", "Account Executive", "crew", aeAccess === true],
    ["/sales-quotes", "Sales quotes", "invoices", featureOn("account_executives") && memberships.some(m => m.orgs.kind === "production" && m.role === "admin")],
    ["/admin", "MAVS Admin", "settings", !!adm],
    ["/quiz", "Skills quiz", "classes", kind !== "planner"],
    ["/evaluations", "Evaluations", "classes", kind === "production"],
    ["/help", "Help & support", "suggest", true],
    ["/profile", "Profile", "profile", true],
    ["/plans", "Plans & Billing", "plans", true],
    ["/settings", "Settings", "settings", true],
  ];
  // Unread notifications for the menu badge: this person's own rows only (same query as the header bell).
  const unread = ud?.unreadCount ?? 0;
  const unreadAt = new Date().toISOString();
  const personalTechnician = !inAdmin && !active.startsWith("/account-executive");
  const basicTechnician = personalTechnician && technicianPlan === "free_basic";
  const proTechnician = personalTechnician && technicianPlan === "free_pro";
  const eligible = tabs.filter((t) => t[3] && !(basicTechnician && isTechnicianMenuItem(t[0])) && !(FEATURE_OF[t[0]] && off.has(FEATURE_OF[t[0]])) && !(tech && OFFICE_ONLY.has(t[0])));
  const shown = eligible.filter(t => t[0] !== "/profile");
  const sideItems = applyMenu(shown, ui.side);
  const bottomItems = ui.bottom === null ? shown.filter(t => DEFAULT_BOTTOM.includes(t[0])) : applyMenu(shown, ui.bottom);
  // Help, support and suggestions share a single navigation entry.
  // Account workstations (docs/plans/workstations.md). Ships disabled (MAVS_FEATURES: workstations); while off, the menu
  // and its queries are exactly as before. Display only: every page and function keeps its own access checks.
  const wsOn = featureOn("workstations") && !!user;
  let ws: Workstation[] = [];
  let dept = new Map<string, string | null>();
  if (wsOn) {
    dept = new Map(((ud?.deptRows ?? []) as { org_id: string; department: string | null }[]).map((r) => [r.org_id, r.department]));
    ws = workstations({ isFreelancer, inhouseTech: tech, admin: adm ? { role: adm.role, state: adm.state } : null, platformAe: aeAccess === true,
      memberships: memberships.map((m) => ({ org_id: m.org_id, role: m.role, department: dept.get(m.org_id) ?? null, orgs: m.orgs })) });
  }
  const here = wsOn ? currentWorkstation(ws, active) : null;
  const platformWs = ws.find((w) => w.key === "platform");
  // Platform items leave the company menu and get their own group; "/admin" reads "Super Admin" for Super Admins.
  const relabel = (t: [string, string, string, boolean]): [string, string, string, boolean] =>
    wsOn && t[0] === "/admin" && platformWs?.subs.some((x) => x.key === "super_admin") ? ["/admin", "Super Admin", t[2], t[3]] : t;
  // Subaccounts are navigation shortcuts to already available workspaces. Their pages retain their own access checks.
  const routeKey = (href: string) => href.split("?")[0];
  const subDefs = wsOn ? [...(here?.subs ?? []), ...(platformWs?.subs ?? [])] : [];
  const subItems: [string, string, string, boolean][] = [];
  for (const sub of subDefs) {
    const item = shown.find((t) => routeKey(t[0]) === routeKey(sub.href));
    if (item && !subItems.some((t) => routeKey(t[0]) === routeKey(sub.href))) {
      subItems.push([sub.href, sub.label, item[2], true]);
    }
  }
  const subKeys = new Set(subItems.map((t) => routeKey(t[0])));
  const isPlatformSub = (href: string) => PLATFORM_ROUTES.has(href) && subKeys.has(routeKey(href));
  const companySide = wsOn ? sideItems.filter((t) => !PLATFORM_ROUTES.has(t[0])) : sideItems;
  const platformSide = wsOn ? sideItems.filter((t) => PLATFORM_ROUTES.has(t[0]) && !isPlatformSub(t[0])).map(relabel) : [];
  // Keep ordinary shortcuts in the outlined box and put platform subaccounts at the bottom.
  const hereMem = here?.orgId ? memberships.find((m) => m.org_id === here.orgId) : undefined;
  const bar = wsOn ? accountBar(barKey(here, hereMem ? { role: hereMem.role, department: dept.get(hereMem.org_id) ?? null } : undefined), shown.map((t) => t[0])) : [];
  const sidebarBar = bar.filter((b) => !isPlatformSub(b.href));
  const layout = wsOn ? sidebarLayout(companySide, sidebarBar) : null;
  const boxItems = sidebarBar.filter((b) => !(FIXED_TOP as readonly string[]).includes(b.href)).map((b): [string, string, string, boolean] => [b.href, b.label, b.icon, true]);
  const platformRest = platformSide;
  const phoneKey = wsOn ? phoneBarKey(here, hereMem ? { role: hereMem.role, department: dept.get(hereMem.org_id) ?? null } : undefined, active, !free) : null;
  // Dashboard sharing follows the same personal/company workstation context as the navigation.
  let shareDepartment = memberships[0] ? dept.get(memberships[0].org_id) : null;
  if (active === "/" && user && !wsOn && !isFreelancer && memberships[0]?.orgs.kind === "production") {
    shareDepartment = shareDeptRes?.data?.department ?? null;
  }
  const shareKey = shareWorkstation({ freelancer: isFreelancer, inhouse: tech, kind: memberships[0]?.orgs.kind,
    role: memberships[0]?.role, department: shareDepartment });
  const phoneBar = wsOn ? customizePhoneBar(accountBar(phoneKey, shown.map((t) => t[0])), ui.bottom) : [];
  const wsBottom = wsOn ? phoneBar.map((b) => ({ href: b.href, label: b.label, icon: ICON[b.icon] })) : null;
  // Menu organizer (switch: menu_organizer, on top of workstations). The right-side menu keeps the standard items; this
  // workstation's pages fill the slide-up menu, the bottom bar (first 5) and the desktop
  // sidebar. Display only: the list is built from pages already in this account's menu, and each page checks access.
  // Everyone gets the standard order: "Organize menu" was removed (owner, 2026-12-31), so saved orders are ignored and
  // nobody is left with pages they hid and can no longer bring back.
  const orgOn = wsOn && featureOn("menu_organizer") && !!phoneKey;
  const toO = ([href, label, icon]: [string, string, string, boolean]): OItem => ({ href, label, icon });
  const toT = (o: OItem): [string, string, string, boolean] => [o.href, o.label, o.icon, true];
  const toM = (o: OItem) => ({ href: o.href, label: o.label, icon: ICON[o.icon] });
  const wsMenu = orgOn ? organize(workstationList(phoneBar, shown.filter((t) => !isPlatformSub(t[0])).map(relabel).map(toO))) : null;
  // Super Admin workstation on a phone: the bottom popup holds the MAVS Admin sections this admin may open, instead of
  // the workstation list, and admin pages drop their section list at the top (owner, 2027-01-01). Computers keep the
  // left column. Only when the popup is on, so no one is left without a way between admin sections.
  const adminSheet = wsMenu && phoneKey === "super_admin" && adm ? adminSheetGroups(adm.permissions, adm.role === "super_admin", active) : undefined;
  const adminSheetOn = !!adminSheet?.length;
  const fixedKeys = new Set<string>(FIXED_TOP);
  const orgSide = wsMenu ? {
    top: FIXED_TOP.map((h) => shown.find((t) => t[0] === h)).filter((t): t is [string, string, string, boolean] => !!t),
    box: wsMenu.bar.filter((o) => !fixedKeys.has(itemKey(o.href))).map(toT),
    after: wsMenu.visible.slice(wsMenu.bar.length).filter((o) => !fixedKeys.has(itemKey(o.href))).map(toT),
    std: shown.filter((t) => isStandard(t[0]) && !fixedKeys.has(t[0]) && !isPlatformSub(t[0])).map(relabel),
  } : null;
  const navActive = active === "/notifications" || active === "/calendar" || active === "/history" ? "/" : ["/help", "/support", "/suggest"].includes(active) ? "/help" : active;
  const mi = (t: [string, string, string, boolean]) => { const [href, label, icon] = relabel(t);
    return { href, label, icon: ICON[icon], group: wsOn && PLATFORM_ROUTES.has(href) ? "Platform Administration" : undefined }; };
  const link = ([href, label, icon]: [string, string, string, boolean]) => (
    <Link key={href} href={href} className={navActive === href || (href.startsWith("/schedule?") && navActive === "/schedule") || (href === "/admin" && navActive.startsWith("/admin") && !bar.some((x) => x.href !== "/admin" && x.href === navActive)) ? "on" : ""} aria-current={navActive === href || (href.startsWith("/schedule?") && navActive === "/schedule") ? "page" : undefined}><Svg k={icon} />{label}{href === "/" && <UnreadBadge initial={unread} at={unreadAt} />}</Link>
  );
  // Keep the existing sidebar order and group only the seven Pro technician links.
  const technicianSidebar = proTechnician ? (orgSide ? [...orgSide.top, ...orgSide.box, ...orgSide.after, ...orgSide.std] :
    layout ? [...layout.top, ...boxItems, ...layout.rest] : companySide) : [];
  const technicianParts = splitTechnicianItems(technicianSidebar);
  const originalBottom = wsMenu ? wsMenu.bar.map(toM) : wsBottom ?? bottomItems.map(mi);
  const proBottom = proTechnician && !wsMenu ? [...originalBottom, ...TECHNICIAN_MENU
    .filter((href) => !originalBottom.some((i) => i.href === href))
    .flatMap((href) => { const item = shown.find((t) => t[0] === href); return item ? [mi(item)] : []; })] : originalBottom;
  return (
    <div className="app" style={{
      "--header-height": `${ui.headerHeight}px`, "--bottom-height": `${ui.bottomHeight}px`,
      "--header-logo-size": `${Math.min(ui.headerLogoSize, ui.headerHeight - 8)}px`, "--sidebar-logo-size": `${ui.sidebarLogoSize}px`
    } as CSSProperties} data-brand={brand?.kind} data-brand-org={brand?.orgId ?? undefined}>
        {user && <AutoLogoutHost admin={!!adm} brand={brand} />}
      {brand?.kind === "company" && brand.primary && <style data-testid="brand-style" dangerouslySetInnerHTML={{ __html: brandCss(brand.primary) }} />}
      <aside className={wsOn ? "side ws-side" : "side"} data-testid={wsOn ? "ws-side" : undefined}>
        <BrandLogo brand={brand} where="side" showPlatformLogo={showPlatformLogo} platformLogoUrl={navLogoUrl("sidebar")}
          platformLogoDarkUrl={navLogoUrl("sidebar_dark")} />
        {here && here.key !== "platform" && <div className="ws-head" data-testid="ws-head"><span className="ws-k">{here.label}</span>
          {here.orgName && <span className="ws-o">{here.orgName}</span>}</div>}
        <nav className="nav" aria-label={here ? `${here.label} menu` : undefined}>{proTechnician ? <>{technicianParts.before.map(link)}
          {technicianParts.group.length > 0 && <div className="nav-grp technician-menu-group" role="group" aria-label="Technician features" data-testid="technician-group">{technicianParts.group.map(link)}</div>}
          {technicianParts.after.map(link)}</> : orgSide ? <>{orgSide.top.map(link)}
          {orgSide.box.length > 0 && <div className="nav-grp" role="group" aria-label="Your shortcuts" data-testid="ws-box">{orgSide.box.map(link)}</div>}
          {orgSide.after.map(link)}{orgSide.std.map(link)}</> : layout ? <>{layout.top.map(link)}
          {boxItems.length > 0 && <div className="nav-grp" role="group" aria-label="Your shortcuts" data-testid="ws-box">{boxItems.map(link)}</div>}
          {layout.rest.map(link)}</> : companySide.map(link)}
          {!orgSide && platformRest.length > 0 && <div className="ws-grp" role="group" aria-label="Platform Administration" data-testid="ws-platform">
            <span className="ws-k">Platform Administration</span>{platformRest.map(link)}</div>}
          {subItems.length > 0 && <div className="ws-grp" role="group" aria-label="Subaccounts" data-testid="ws-subaccounts">
            <span className="ws-k">Subaccounts</span>{subItems.map(link)}</div>}</nav>
        <div className="foot">Pilot. Every company, person and show is fictional. Billing is off.
          <form action="/auth/signout" method="post"><button className="so" style={{ marginTop: 10 }}>Sign out</button></form>
        </div>
      </aside>
      <div>
        <header className="top account-header">
          <HeaderLogo companyLogoUrl={headerCompanyLogo} companyLogoDarkUrl={headerCompanyDarkLogo} darkInk={headerDarkInk} showPlatformLogo={showPlatformLogo}
            platformLogoUrl={navLogoUrl("header")} fallbackName={brand.name} isPlatformBrand={brand.kind === "platform"} />
          {active === "/" && user && <DashboardShare workstation={shareKey} />}
          <div className="who"><Bell /><Link href="/profile" className="who-link" aria-label={`Open profile for ${name}`}><Avatar name={name} photo={me} /><span className="nm" data-testid="who-name"><b>{name}</b><small data-testid="who-title">{jobTitle}</small></span></Link>
            <form action="/auth/signout" method="post"><button className="so">Sign out</button></form>
          </div>
          <MobileMenu hideBottom={basicTechnician} groupTechnicians={proTechnician} active={navActive} name={name} role={jobTitle} barLabel={wsMenu ? MENU_TITLE[phoneKey!] : wsOn && phoneKey === "freelancer" ? "Freelancer Menu" : free ? "Technician Menu" : "Shortcuts"} avatar={<Avatar name={name} photo={me} />}
            fixedShortcuts={wsOn}
            logo={<BrandLogo brand={brand} where="drawer" showPlatformLogo={showPlatformLogo} platformLogoUrl={navLogoUrl("sidebar")}
              platformLogoDarkUrl={navLogoUrl("sidebar_dark")} />}
            unread={unread} unreadAt={unreadAt}
            bottom={proBottom}
            rest={wsMenu ? shown.filter((t) => isStandard(t[0]) && !isPlatformSub(t[0])).map(mi) : sideItems.filter((t) => !isPlatformSub(t[0])).map(mi)}
            sheet={wsMenu ? { title: MENU_TITLE[phoneKey!], ws: phoneKey!, items: wsMenu.visible.map(toM), hidden: wsMenu.hidden.map(toM),
              // Super Admin: the MAVS Admin sections this admin may open, in place of the workstation list (owner, 2027-01-01).
              groups: adminSheet } : undefined}
            subaccounts={subItems.map(([href, label, icon]) => ({ href, label, icon: ICON[icon], group: "Subaccounts" }))}
            workstation={here && here.key !== "platform" ? [here.label, here.orgName].filter(Boolean).join(" · ") : undefined} />
        </header>
        {active === "/" && !headerShowsPlatformLogo && <div className="wm-anchor"><span className="wm" aria-hidden="true" data-testid="watermark" /></div>}
        {typeof testAs === "string" && testAs && <div className="site-banners"><div className="site-banner info" role="status" data-testid="test-account-banner">
          <div><b>Test account: {testAs}.</b><span> You&apos;re seeing MyAVSpace as this kind of user. Nothing here is visible to real people.</span></div>
          <form action="/auth/signout" method="post"><button className="btn sm">Back to my account</button></form>
        </div></div>}
        {unverified && <div className="site-banners"><div className="site-banner warning" role="status" data-testid="verify-email-banner">
          <div><b>Verify your email</b><span> to join companies, apply to gigs, see pay and receive offers.</span> <a href="/verify-email">Enter your code</a></div>
        </div></div>}
        {!inAdmin && <SiteBanner items={(notices ?? []) as { id: string; kind: string; title: string; body: string | null; link_url: string | null; link_label: string | null }[]} />}
        <main className={inAdmin ? undefined : fx ? "fx" : pd && featureOn("production_home") ? "pd" : undefined}>{inAdmin ? <div className={`adm-layout${adminSheetOn ? " adm-sheet" : ""}`}><AdminNav active={active} perms={adm!.permissions} isSuper={adm!.role === "super_admin"} /><div className="adm-main">{children}</div></div> : <>{active === "/" && <PushPrompt />}{children}</>}</main>
        {user && !unverified && (!inAdmin || (featureOn("ai_account_lookups") && featureOn("ai_usage_enforcement"))) && assistantAvailable(user.id) && (featureOn("ai_usage_enforcement") ? <MeteredAssistant accountAware={featureOn("ai_account_lookups")} /> : <VoiceAssistant />)}
        {inAdmin && <AdminIdle />}
      </div>
    </div>
  );
}

export const fmtDate = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
export { formatTime as fmtTime } from "@/lib/call-time";
export const money = (n: number | string) => Number(n).toLocaleString("en-US", { style: "currency", currency: "USD" });
const CHIP: Record<string, string> = { approved: "green", confirmed: "green", filled: "green", sent: "amber", routed: "blue", staffing: "blue", quoted: "amber", declined: "red", draft: "" };
export function Chip({ s, label, testid }: { s: string; label?: string; testid?: string }) {
  return <span className={`chip ${CHIP[s] ?? ""}`} data-testid={testid} style={{ textTransform: "capitalize" }}>{label ?? s}</span>;
}

// Company branding for the one company this person belongs to, or MyAVSpace. The database answers only while branding
// is on there and only to a current member (get_org_branding); a missing function (database update not applied yet)
// or no answer falls back to the company name with MyAVSpace colors; nothing fails. The logo is this app's own path,
// checked again by the database on every request (src/app/api/company-logo/[org]/route.ts).
async function loadBrand(sb: Awaited<ReturnType<typeof createClient>>, memberships: Membership[], inAdminArea: boolean): Promise<Brand> {
  const first = resolveBrand(memberships, inAdminArea, null);
  if (first.kind !== "company" || !first.orgId) return first;
  const themes = await sb.rpc("get_org_branding_themes", { p_org: first.orgId });
  const { data, error } = (themes.error || themes.data === null) ? await sb.rpc("get_org_branding", { p_org: first.orgId }) : themes;
  const row = !error && Array.isArray(data) && data.length === 1
    ? (data[0] as { org_id: string; primary_color: string | null; slogan: string | null; has_logo: boolean; logo_version: number; has_dark_logo?: boolean; dark_logo_version?: number })
    : null;
  if (!row || row.org_id !== first.orgId) return first;
  const darkLogo = row.has_dark_logo && row.dark_logo_version ? logoPath(first.orgId, row.dark_logo_version) : null;
  const darkUrl = darkLogo ? darkLogo + "&theme=dark" : null;
  const logo_url = row.has_logo === true ? logoPath(first.orgId, row.logo_version) : null;
  const b: OrgBranding = { org_id: row.org_id, primary_color: row.primary_color, slogan: row.slogan, logo_url };
  const resolved = resolveBrand(memberships, inAdminArea, b);
  return { ...resolved, logoUrl: row.has_logo ? resolved.logoUrl : darkUrl, logoDarkUrl: row.has_logo && darkUrl ? darkUrl : null };
}
