// Auto logout after inactivity (Settings > Auto logout). Pure rules shared by the proxy, the server and the browser.
//
// The choice is kept on this device for this account, in a cookie. No database change. The server decides: the proxy
// compares the last activity (a cookie stamped by the server's own clock) with the saved limit on every request, so a
// closed, sleeping or tampered-with tab can't keep a session past the limit. The browser timer (src/app/AutoLogout.tsx)
// only makes it happen on time while a page is open.
//
// This sits on top of the existing rules and replaces none of them: the MAVS Admin 15-minute lock, 8-hour limit, two-step
// sign-in and "confirm it's you" checks are separate and decided by the database (SECURITY.md).

export const AUTO_LOGOUT_MINUTES = [15, 30, 60, 240] as const;
export type AutoLogoutChoice = "15" | "30" | "60" | "240" | "off";
export const AUTO_LOGOUT_LABEL: Record<AutoLogoutChoice, string> = { "15": "15 minutes", "30": "30 minutes", "60": "1 hour", "240": "4 hours", off: "Off" };
/** MAVS administrators can't choose Off. Until they pick a time, the longest one applies. */
export const ADMIN_DEFAULT_MINUTES = 240;

export const LAST_ACTIVE_COOKIE = "last_active";
// A short-lived UI hint set only on a successful sign-in. It never grants access.
export const SIGN_IN_HANDOFF_COOKIE = "mavs-sign-in-handoff";
export const SIGN_IN_HANDOFF_OPTIONS = { path: "/", maxAge: 60, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production" };
/** One cookie per account, so two people sharing a device keep their own choice. */
export const autoLogoutCookie = (userId: string) => `auto_logout_${userId.replace(/[^a-z0-9]/gi, "").slice(0, 8).toLowerCase()}`;
export const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function parseChoice(v: unknown): AutoLogoutChoice | null {
  return typeof v === "string" && Object.hasOwn(AUTO_LOGOUT_LABEL, v) ? (v as AutoLogoutChoice) : null;
}
/** The saved limit in minutes, or null when there is none (never chosen, Off, or not one of ours). */
export function savedMinutes(v: unknown): number | null {
  const c = parseChoice(v);
  return c && c !== "off" ? Number(c) : null;
}
export function effectiveChoice(v: unknown, offAllowed: boolean): AutoLogoutChoice {
  const c = parseChoice(v) ?? "off";
  return c === "off" && !offAllowed ? (String(ADMIN_DEFAULT_MINUTES) as AutoLogoutChoice) : c;
}
export const choicesFor = (offAllowed: boolean): AutoLogoutChoice[] => ["15", "30", "60", "240", ...(offAllowed ? ["off" as const] : [])];

type Claims = { amr?: unknown; iat?: unknown };
/** When this session was signed in (ms), from the access token's sign-in methods. Token refreshes don't move it. */
export function signedInAt(accessToken: string | null | undefined): number | null {
  try {
    const part = (accessToken ?? "").split(".")[1];
    if (!part) return null;
    const c = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))) as Claims;
    const times = (Array.isArray(c.amr) ? c.amr : []).map((a) => Number((a as { timestamp?: unknown } | null)?.timestamp)).filter((n) => Number.isFinite(n) && n > 0);
    return times.length ? Math.max(...times) * 1000 : null;
  } catch { return null; }
}

/**
 * Has this session been inactive for longer than the limit? The sign-in itself counts as activity, so an old stamp left
 * by an earlier session never ends a new one. A stamp from the future is ignored. With no usable time at all, the
 * session counts as expired: signing in again is the safe answer.
 */
export function idleExpired({ minutes, lastActive, signedIn, now }: { minutes: number | null; lastActive: unknown; signedIn: number | null; now: number }): boolean {
  if (!minutes) return false;
  const stamp = Number(lastActive);
  const last = Math.max(Number.isFinite(stamp) && stamp <= now + 60_000 ? stamp : 0, signedIn ?? 0);
  return now - last >= minutes * 60_000;
}

/** Supabase's session cookies (sb-<project>-auth-token, possibly in numbered parts); not the sign-in link's verifier. */
export const isSessionCookie = (name: string) => /^sb-.+-auth-token(\.\d+)?$/.test(name);

// Requests that are themselves signing someone in: ending the old session here could cancel the new one. Nothing is
// shown or changed by them under the old session, and the very next request is checked as usual.
export function skipsIdleCheck(path: string, method: string): boolean {
  if (path.startsWith("/auth/")) return true;
  return method === "POST" && (path === "/login" || path.startsWith("/login/") || path === "/signup" || path === "/mavs-admin/login");
}

export const isAdminArea = (path: string) => path === "/admin" || path.startsWith("/admin/") || path.startsWith("/mavs-admin/");
export type LogoutReason = "inactive" | "signed-out";
export const LOGOUT_MESSAGE: Record<LogoutReason, string> = {
  inactive: "You were logged out because there was no activity. Log in again to continue.",
  "signed-out": "You were logged out. Log in again to continue.",
};
export const logoutMessage = (r: unknown): string | undefined => typeof r === "string" && Object.hasOwn(LOGOUT_MESSAGE, r) ? LOGOUT_MESSAGE[r as LogoutReason] : undefined;
/** The normal sign-in page for where the person was: the admin sign-in for admin pages, /login for everything else. */
export function signInPath(path: string, search: string, reason: LogoutReason): string {
  if (!isAdminArea(path)) return `/login?reason=${reason}`;
  const next = path === "/admin" || path.startsWith("/admin/") ? `next=${encodeURIComponent(path + search)}&` : "";
  return `/mavs-admin/login?${next}reason=${reason}`;
}
