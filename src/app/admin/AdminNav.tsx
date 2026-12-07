import Link from "next/link";
import LucideIcon from "../LucideIcon";

// MAVS Admin sections, grouped. Sections not built yet show with the phase they arrive in; each link appears only
// for admins whose permissions cover it (the database checks again on every request).
type Item = { label: string; href: string | null; icon: string; ok: (p: string[], super_: boolean) => boolean; soon?: string; match?: string[] };
const any = (...ps: string[]) => (p: string[]) => ps.some((x) => p.includes(x));
export const ADMIN_GROUPS: { title: string; items: Item[] }[] = [
  { title: "Overview", items: [{ label: "Overview", href: "/admin", icon: "presentation", ok: () => true }] },
  { title: "People", items: [
    { label: "Accounts & Sign-ups", href: "/admin/signups", icon: "users", ok: any("accounts", "billing", "support") },
    { label: "Memberships & Plans", href: "/admin/memberships", icon: "package", ok: any("billing", "support"), match: ["/admin/plans", "/admin/batches", "/admin/promos"] },
  ] },
  { title: "Revenue", items: [
    { label: "Advertising", href: null, icon: "presentation", ok: any("advertising"), soon: "Phase 5" },
    { label: "Revenue & Billing", href: "/admin/fees", icon: "award", ok: any("billing", "support") },
  ] },
  { title: "Content", items: [
    { label: "Position Directory", href: "/admin/directory", icon: "list-checks", ok: any("content") },
    { label: "Quiz Management", href: "/admin/quizzes", icon: "clipboard-check", ok: any("content"), match: ["/admin/gear"] },
    { label: "Content Management", href: null, icon: "book-open", ok: any("content"), soon: "Phase 6" },
  ] },
  { title: "Engagement", items: [
    { label: "Communications", href: null, icon: "video", ok: any("communications"), soon: "Phase 7" },
    { label: "Marketplace", href: null, icon: "package", ok: any("moderation"), soon: "Phase 9" },
  ] },
  { title: "Platform", items: [
    { label: "Feature Management", href: null, icon: "lightbulb", ok: any("settings"), soon: "Phase 6" },
    { label: "Reports & Analytics", href: null, icon: "presentation", ok: any("analytics"), soon: "Phase 8" },
    { label: "Support & Moderation", href: null, icon: "headphones", ok: any("support", "moderation"), soon: "Phase 9" },
    { label: "Security Center", href: "/admin/security", icon: "shield-check", ok: (_p, s) => s },
    { label: "Integrations", href: null, icon: "external-link", ok: any("settings"), soon: "Phase 10" },
    { label: "Platform Settings", href: null, icon: "wrench", ok: any("settings"), soon: "Phase 10" },
  ] },
];

export default function AdminNav({ active, perms, isSuper }: { active: string; perms: string[]; isSuper: boolean }) {
  const on = (it: Item) => !!it.href && (active === it.href || (it.href !== "/admin" && active.startsWith(it.href)) || (it.match ?? []).some((m) => active.startsWith(m)));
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
