export type MenuEntry = { href: string; label: string; icon: string };
export type UiCustomization = {
  headerHeight: number;
  bottomHeight: number;
  headerLogoSize: number;
  sidebarLogoSize: number;
  appName: string;
  appShortName: string;
  appThemeColor: string;
  side: MenuEntry[] | null;
  bottom: MenuEntry[] | null;
};

export const DEFAULT_UI: UiCustomization = {
  headerHeight: 64, bottomHeight: 52, headerLogoSize: 52, sidebarLogoSize: 55,
  appName: "MyAVSpace", appShortName: "MyAVSpace", appThemeColor: "#8208c9",
  side: null, bottom: null,
};

export const MENU_CATALOG: MenuEntry[] = [
  ["/notifications", "Notifications", "bell"], ["/", "Dashboard", "dashboard"],
  ["/messages", "Messages", "bulletin"], ["/bulletin", "Bulletin", "bulletin"],
  ["/tasks", "Tasks", "tasks"], ["/classes", "Classes", "classes"],
  ["/gigs", "Gigs", "gigs"], ["/jobs", "Jobs", "jobs"],
  ["/schedule", "Crew Schedule", "schedule"], ["/invoices", "Invoices", "invoices"],
  ["/find-av", "Find AV Services", "find"], ["/requests", "Quote requests", "invoices"],
  ["/crew", "Crew Roster", "crew"], ["/find", "Find freelancers", "find"],
  ["/warehouse", "Warehouse", "warehouse"], ["/rentals", "Rentals", "rentals"],
  ["/billing", "Invoices", "invoices"], ["/team", "Team & invites", "team"],
  ["/account-executive", "Account Executive", "crew"], ["/sales-quotes", "Sales quotes", "invoices"],
  ["/admin", "MAVS Admin", "settings"], ["/quiz", "Skills quiz", "classes"],
  ["/evaluations", "Evaluations", "classes"], ["/help", "Help & support", "suggest"],
  ["/plans", "Plans & Billing", "plans"], ["/settings", "Settings", "settings"],
].map(([href, label, icon]) => ({ href, label, icon }));

/** Pages a Super Admin can add to a menu. Notifications live on the Dashboard; the route stays in MENU_CATALOG so menus
 *  saved before that change still load. */
export const MENU_CHOICES: MenuEntry[] = MENU_CATALOG.filter((x) => x.href !== "/notifications");

export const MENU_ICON_NAMES = ["productions", "schedule", "crew", "team", "profile", "dashboard", "settings", "bulletin", "tasks", "classes", "jobs", "bell", "gigs", "find", "suggest", "plans", "warehouse", "rentals", "invoices"] as const;
export const DEFAULT_BOTTOM = ["/bulletin", "/tasks", "/classes", "/gigs", "/jobs"];
export const menuKey = (href: string) => href === "/schedule?mode=crew" ? "/schedule" : href;

export function safeMenuHref(href: string): boolean {
  if (MENU_CATALOG.some(x => x.href === href)) return true;
  try {
    const u = new URL(href);
    return u.protocol === "https:" && !!u.hostname && !u.username && !u.password && href.length <= 500;
  } catch { return false; }
}

export function parseUi(value: unknown): UiCustomization {
  if (!value || typeof value !== "object") return { ...DEFAULT_UI };
  const v = value as Record<string, unknown>;
  const number = (k: keyof UiCustomization, min: number, max: number) =>
    typeof v[k] === "number" && Number.isInteger(v[k]) && (v[k] as number) >= min && (v[k] as number) <= max
      ? v[k] as number : DEFAULT_UI[k] as number;
  const name = (k: "appName" | "appShortName", max: number) =>
    typeof v[k] === "string" && (v[k] as string).trim().length > 0 && (v[k] as string).trim().length <= max
      ? (v[k] as string).trim() : DEFAULT_UI[k];
  const menu = (x: unknown): MenuEntry[] | null => {
    if (!Array.isArray(x) || x.length > 40) return null;
    const seen = new Set<string>();
    const result: MenuEntry[] = [];
    for (const item of x) {
      if (!item || typeof item.href !== "string" || !safeMenuHref(item.href) ||
          typeof item.label !== "string" || !item.label.trim() || item.label.trim().length > 40 ||
          !MENU_ICON_NAMES.some(i => i === item.icon) || seen.has(item.href)) return null;
      seen.add(item.href);
      result.push({ href: item.href, label: item.label.trim(), icon: item.icon });
    }
    return result;
  };
  return {
    headerHeight: number("headerHeight", 48, 160), bottomHeight: number("bottomHeight", 44, 120),
    headerLogoSize: number("headerLogoSize", 20, 140), sidebarLogoSize: number("sidebarLogoSize", 20, 140),
    appName: name("appName", 60), appShortName: name("appShortName", 20),
    appThemeColor: typeof v.appThemeColor === "string" && /^#[0-9a-f]{6}$/i.test(v.appThemeColor) ? v.appThemeColor : DEFAULT_UI.appThemeColor,
    side: menu(v.side), bottom: menu(v.bottom),
  };
}

// Only routes already permitted for this account may be included. External HTTPS links
// are explicitly configured by a Super Admin.
export function applyMenu<T extends [string, string, string, boolean]>(shown: T[], entries: MenuEntry[] | null): T[] {
  if (entries === null) return shown;
  const allowed = new Map(shown.map(t => [menuKey(t[0]), t]));
  const result: T[] = [];
  for (const e of entries) {
    const original = allowed.get(e.href);
    if (original) result.push([original[0], e.label, e.icon, true] as T);
    else if (e.href.startsWith("https://") && safeMenuHref(e.href)) result.push([e.href, e.label, e.icon, true] as T);
  }
  return result;
}
