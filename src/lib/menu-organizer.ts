// Menu organizer (switch: menu_organizer, on top of workstations). Owner direction on Issue #12, 2026-12-31:
//   * Right-side menu: the standard items everyone has (STANDARD below).
//   * Bottom: the workstation's title with an arrow, above 5 shortcut slots. The title slides the workstation's full
//     list up from the bottom.
//   * The desktop sidebar follows the same order. Reordering by each user ("Organize menu") was removed the same day.
// Display only: a page appears only if it is already in this account's menu, and every page keeps its own access checks.
// Pure rules, unit-tested (tests/unit/menu-organizer.test.mjs).

import type { BarKey } from "./workstation-menu";

export type OItem = { href: string; label: string; icon: string };
export type MenuPref = { order: string[]; hidden: string[] };

/** Items that stay in the right-side menu, not in a workstation list: the ones every user has, plus MAVS Admin for
 *  platform admins (owner, 2026-12-31). Each still shows only when the account already has it in its menu. */
export const STANDARD = ["/notifications", "/", "/messages", "/help", "/profile", "/plans", "/settings", "/admin"] as const;
export const BAR_SLOTS = 5;
export const MAX_ITEMS = 60;

export const MENU_TITLE: Record<BarKey, string> = {
  freelancer: "Freelancer Menu", staff: "Staff Menu", labor_provider: "Labor Provider Menu", production: "Production Menu",
  labor_department: "Labor Department Menu", event_planner: "Event Planner Menu", super_admin: "Super Admin Menu",
  platform_ae: "Account Executive Menu",
};

/** Saved keys ignore the query string ("/schedule?mode=crew" and "/schedule" are the same page). */
export const itemKey = (href: string) => href.split("?")[0];
export const isStandard = (href: string) => (STANDARD as readonly string[]).includes(itemKey(href));

/** A workstation's list: its default bar first (as today), then its other pages, each page once. */
export function workstationList(bar: OItem[], others: OItem[]): OItem[] {
  const seen = new Set<string>();
  const out: OItem[] = [];
  // MAVS Admin lives in the right-side menu even where it is part of a workstation's default bar (Super Admin).
  for (const i of [...bar.filter((b) => itemKey(b.href) !== "/admin"), ...others.filter((o) => !isStandard(o.href))]) {
    const k = itemKey(i.href);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(i);
  }
  return out.slice(0, MAX_ITEMS);
}

/** Applies a user's saved order and hidden items. Pages added later (not in the saved order) keep their default place
 *  after the saved ones, so nothing new is ever lost; saved keys for pages this account no longer has are ignored. */
export function organize(list: OItem[], pref?: MenuPref | null): { visible: OItem[]; hidden: OItem[]; bar: OItem[] } {
  const byKey = new Map(list.map((i) => [itemKey(i.href), i]));
  const used = new Set<string>();
  const ordered: OItem[] = [];
  for (const k of pref?.order ?? []) {
    const i = byKey.get(itemKey(k));
    if (i && !used.has(itemKey(i.href))) { used.add(itemKey(i.href)); ordered.push(i); }
  }
  for (const i of list) if (!used.has(itemKey(i.href))) { used.add(itemKey(i.href)); ordered.push(i); }
  const hide = new Set((pref?.hidden ?? []).map(itemKey));
  const visible = ordered.filter((i) => !hide.has(itemKey(i.href)));
  return { visible, hidden: ordered.filter((i) => hide.has(itemKey(i.href))), bar: visible.slice(0, BAR_SLOTS) };
}
