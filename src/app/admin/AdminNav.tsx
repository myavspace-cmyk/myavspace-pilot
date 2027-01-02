import Link from "next/link";
import LucideIcon from "../LucideIcon";
import { featureOn } from "@/lib/flags";

// MAVS Admin sections, grouped. Sections not built yet show with the phase they arrive in; each link appears only
// for admins whose permissions cover it (the database checks again on every request).
type Item = { label: string; href: string | null; icon: string; ok: (p: string[], super_: boolean) => boolean; soon?: string; match?: string[] };
const any = (...ps: string[]) => (p: string[]) => ps.some((x) => p.includes(x));
export const ADMIN_GROUPS: { title: string; items: Item[] }[] = [
  { title: "Overview", items: [{ label: "Overview", href: "/admin", icon: "presentation", ok: () => true }] },
  { title: "People", items: [
    { label: "Account Executives", href: "/admin/account-executives", icon: "users", ok: (_p, s) => s && featureOn("account_executives") },
    { label: "Accounts & Sign-ups", href: "/admin/signups", icon: "users", ok: any("accounts", "billing", "support") },
    { label: "Memberships & Plans", href: "/admin/memberships", icon: "package", ok: any("billing", "support"), match: ["/admin/plans", "/admin/batches", "/admin/promos"] },
  ] },
  { title: "Revenue", items: [
    { label: "Advertising", href: "/admin/ads", icon: "presentation", ok: any("advertising") },
    { label: "Revenue & Billing", href: "/admin/fees", icon: "award", ok: any("billing", "support") },
    { label: "AI Costs", href: "/admin/ai-costs", icon: "award", ok: any("billing") },
  ] },
  { title: "Content", items: [
    { label: "Position Directory", href: "/admin/directory", icon: "list-checks", ok: any("content") },
    { label: "Quiz Management", href: "/admin/quizzes", icon: "clipboard-check", ok: any("content"), match: ["/admin/gear"] },
    { label: "Content Management", href: "/admin/content", icon: "book-open", ok: any("content") },
  ] },
  { title: "Engagement", items: [
    { label: "Communications", href: "/admin/comms", icon: "video", ok: any("communications") },
    { label: "Share Marketing", href: "/admin/share-marketing", icon: "users", ok: any("communications") },
    { label: "Email", href: "/admin/email", icon: "scroll-text", ok: any("communications") },
    { label: "Marketplace", href: "/admin/marketplace", icon: "package", ok: any("moderation") },
    { label: "Technician Profiles", href: "/admin/profiles", icon: "users", ok: any("accounts", "moderation", "content", "settings") },
  ] },
  { title: "Platform", items: [
    { label: "Feature Management", href: "/admin/features", icon: "lightbulb", ok: any("settings") },
    { label: "Reports & Analytics", href: "/admin/reports", icon: "presentation", ok: any("analytics") },
    { label: "Support & Moderation", href: "/admin/support", icon: "headphones", ok: any("support", "moderation") },
    { label: "Test accounts", href: "/admin/test-accounts", icon: "users", ok: (p, s) => (s || p.includes("support")) && featureOn("test_accounts") },
    { label: "Security Center", href: "/admin/security", icon: "shield-check", ok: (_p, s) => s },
    { label: "Integrations", href: "/admin/integrations", icon: "external-link", ok: any("settings", "billing", "communications") },
    { label: "Platform Settings", href: "/admin/settings", icon: "wrench", ok: any("settings") },
    { label: "Message Groups", href: "/admin/groups", icon: "users", ok: (_p, s) => s && featureOn("message_groups") },
    { label: "Customization", href: "/admin/customization", icon: "wrench", ok: (_p, s) => s },
  ] },
];

/** Is this section the page being shown? Shared with the phone's bottom menu. */
export const adminItemOn = (it: Item, active: string) =>
  !!it.href && (active === it.href || (it.href !== "/admin" && active.startsWith(it.href)) || (it.match ?? []).some((m) => active.startsWith(m)));

/** The MAVS Admin sections this admin may open, grouped, for the phone's bottom menu (Super Admin workstation). */
export function adminSheetGroups(perms: string[], isSuper: boolean, active: string) {
  return ADMIN_GROUPS.map((g) => ({
    title: g.title === "Overview" ? "" : g.title,
    items: g.items.filter((it) => it.href && it.ok(perms, isSuper))
      .map((it) => ({ href: it.href!, label: it.label, icon: "", lucide: it.icon, current: adminItemOn(it, active) })),
  })).filter((g) => g.items.length > 0);
}

export default function AdminNav({ active, perms, isSuper }: { active: string; perms: string[]; isSuper: boolean }) {
  const on = (it: Item) => adminItemOn(it, active);
  return (
    <nav className="adm-nav" aria-label="MAVS Admin sections" data-testid="admin-nav">
      <div className="adm-nav-title"><LucideIcon name="shield-check" size={15} /> MAVS Admin</div>
      {ADMIN_GROUPS.map((g) => {
        const items = g.items.filter((it) => it.ok(perms, isSuper));
        if (!items.length) return null;
        return (
          <div key={g.title} className="adm-nav-group">
            {g.title !== "Overview" && <span className="adm-nav-h">{g.title}</span>}
            {items.map((it) => it.href
              ? <Link key={it.label} href={it.href} className={on(it) ? "on" : ""} aria-current={on(it) ? "page" : undefined}><LucideIcon name={it.icon} size={15} />{it.label}</Link>
              : <span key={it.label} className="soon" title={`Coming in ${it.soon}`}><LucideIcon name={it.icon} size={15} />{it.label}<em>{it.soon}</em></span>)}
          </div>
        );
      })}
    </nav>
  );
}
