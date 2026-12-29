// Workstation menus: the layout agreed with the owner on Issue #12 (demo, 2026-12-28). Pure rules, unit-tested.
// Display only: a shortcut appears only when the account already has that page in its menu (or the page itself
// decides, as noted), and every page keeps its own access checks.
//
//   Sidebar:  Notifications · Dashboard · Messages (fixed, same spot for everyone)
//             [outlined box: this account's own shortcuts = its phone bar minus the fixed three]
//             everything else, then the Platform Administration group
//   Phone:    the same shortcuts as the bottom bar.
//
// Pages agreed but not built yet are left out until they exist (listed in NOT_BUILT).

import type { Workstation } from "./workstation";

export const FIXED_TOP = ["/notifications", "/", "/messages"] as const;

export type BarKey = "freelancer" | "staff" | "labor_provider" | "production" | "labor_department" | "event_planner" | "super_admin" | "platform_ae";
// [href, label, icon, needs]: needs = the menu route that must already be in this account's menu, or null when the
// page itself shows the right view for this account (My Schedule for staff).
export type BarEntry = [string, string, string, string | null];

export const BARS: Record<BarKey, BarEntry[]> = {
  freelancer: [["/bulletin", "Bulletin", "bulletin", "/bulletin"], ["/tasks", "Tasks", "tasks", "/tasks"], ["/classes", "Classes", "classes", "/classes"],
    ["/gigs", "Gigs", "gigs", "/gigs"], ["/jobs", "Jobs", "jobs", "/jobs"]],
  staff: [["/bulletin", "Bulletin", "bulletin", "/bulletin"], ["/tasks", "Tasks", "tasks", "/tasks"], ["/classes", "Classes", "classes", "/classes"],
    ["/schedule?v=agenda", "My Schedule", "schedule", null], ["/messages", "Messages", "bulletin", "/messages"]],
  labor_provider: [["/schedule", "Crew Schedule", "schedule", "/schedule"], ["/tasks", "Tasks", "tasks", "/tasks"], ["/", "Coordinator", "dashboard", "/"],
    ["/crew", "Staff", "crew", "/crew"], ["/find", "Find freelancers", "find", "/find"]],
  production: [["/schedule?mode=crew", "Crew Schedule", "schedule", "/schedule"], ["/requests", "Quote requests", "invoices", "/requests"],
    ["/crew", "Staff Roster", "crew", "/crew"], ["/data", "Data", "plans", "/data"], ["/find", "Find freelancers", "find", "/find"]],
  labor_department: [["/schedule?mode=crew", "Crew Schedule", "schedule", "/schedule"], ["/crew", "Staff Roster", "crew", "/crew"],
    ["/find", "Find freelancers", "find", "/find"], ["/tasks", "Tasks", "tasks", "/tasks"], ["/messages", "Messages", "bulletin", "/messages"]],
  event_planner: [["/", "Shows", "productions", "/"], ["/find-av", "Find AV Services", "find", "/find-av"], ["/requests", "Quote requests", "invoices", "/requests"],
    ["/messages", "Messages", "bulletin", "/messages"], ["/notifications", "Notifications", "bell", "/notifications"]],
  super_admin: [["/admin", "Super Admin", "settings", "/admin"], ["/account-executive", "Account Executive", "crew", "/account-executive"],
    ["/messages", "Messages", "bulletin", "/messages"], ["/admin/signups", "Sign-ups", "team", "/admin"], ["/admin/support", "Support", "suggest", "/admin"]],
  platform_ae: [["/account-executive", "Account Executive", "crew", "/account-executive"], ["/messages", "Messages", "bulletin", "/messages"],
    ["/notifications", "Notifications", "bell", "/notifications"]],
};

/** Agreed shortcuts whose pages don't exist yet. Until they're built, their spots hold existing pages (owner, 2026-12-28):
 *  Staff: Messages for Check-in · Labor Providers: Find freelancers for Data · Production: Data for Companies,
 *  Find freelancers for Labor Department. */
export const NOT_BUILT: Partial<Record<BarKey, string[]>> = {
  staff: ["Check-in"], labor_provider: ["Data"], production: ["Companies", "Labor Department"],
};

/** Which bar this person gets on the current page. */
export function barKey(here: Workstation | null, membership: { role: string; department?: string | null } | undefined): BarKey | null {
  if (!here) return null;
  switch (here.key) {
    case "freelancer": return "freelancer";
    case "staff": return "staff";
    case "labor_provider": return "labor_provider";
    case "event_planner": return "event_planner";
    // Labor Department members (not company admins) get the labor bar; admins and everyone else get Production's.
    case "production": return membership?.department === "labor" && membership.role !== "admin" ? "labor_department" : "production";
    case "platform": return here.subs.some((s) => s.key === "super_admin") ? "super_admin" : "platform_ae";
  }
}

const key = (href: string) => (href === "/schedule?mode=crew" ? "/schedule" : href.split("?")[0]);

/** The bar for this account, keeping only shortcuts to pages already in its menu. */
export function accountBar(k: BarKey | null, menuHrefs: string[]): { href: string; label: string; icon: string }[] {
  if (!k) return [];
  const have = new Set(menuHrefs.map(key));
  return BARS[k].filter(([, , , needs]) => needs === null || have.has(key(needs))).map(([href, label, icon]) => ({ href, label, icon }));
}

/** Splits the sidebar: fixed top three, the outlined box (bar minus the fixed three), then everything else. */
export function sidebarLayout<T extends [string, ...unknown[]]>(items: T[], bar: { href: string }[]) {
  const fixed = new Set<string>(FIXED_TOP);
  const boxKeys = new Set(bar.filter((b) => !fixed.has(b.href)).map((b) => key(b.href)));
  const top = FIXED_TOP.map((h) => items.find((t) => t[0] === h)).filter((t): t is T => !!t);
  const rest = items.filter((t) => !fixed.has(t[0]) && !boxKeys.has(key(t[0])));
  return { top, rest, inBox: (href: string) => boxKeys.has(key(href)) };
}

/** Personal pages can be shown before a freelancer joins a labor roster. The Settings
 * workspace calls these Freelancer; keep their phone shortcuts consistent with that label.
 * Platform pages still use the platform bar when explicitly opened. */
export function phoneBarKey(here: Workstation | null, membership: { role: string; department?: string | null } | undefined,
  path: string, hasCompany: boolean): BarKey | null {
  const platformPage = path === "/admin" || path.startsWith("/admin/") ||
    path === "/account-executive" || path.startsWith("/account-executive/");
  if (!hasCompany && !platformPage && (!here || here.key === "platform")) return "freelancer";
  return barKey(here, membership);
}

/** Apply global customization only to shortcuts belonging to the current workstation.
 * A customization for another workstation must never replace this one's bar. */
export function customizePhoneBar(
  bar: { href: string; label: string; icon: string }[],
  entries: { href: string; label: string; icon: string }[] | null,
): { href: string; label: string; icon: string }[] {
  if (!entries?.length) return bar;
  const allowed = new Map(bar.map(item => [key(item.href), item]));
  const used = new Set<string>();
  const customized: typeof bar = [];
  for (const entry of entries) {
    const item = allowed.get(key(entry.href));
    if (!item || used.has(item.href)) continue;
    used.add(item.href);
    customized.push({ href: item.href, label: item.href.includes("?") ? item.label : entry.label, icon: entry.icon });
  }
  return customized.length ? customized : bar;
}
