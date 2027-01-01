// Browser side of auto logout: what the open tabs of one browser share. localStorage holds the last activity, and a
// BroadcastChannel tells the other tabs about a logout, a new limit, or that the app is already open. Nothing here
// grants access: the server checks every request (src/proxy.ts).
import type { LogoutReason } from "@/lib/auto-logout";

export const ACTIVITY_URL = "/api/session-activity";
export const OPEN_KEY = "mavs-app-open";      // sessionStorage: this tab's visit has been confirmed
export const LAST_KEY = "mavs-last-active";   // localStorage: last activity in any tab (this device's clock)
export const SEEN_KEY = "mavs-last-open";     // localStorage: when the app was last on screen

export type TabMessage =
  | { t: "hello"; uid: string } | { t: "here"; uid: string } | { t: "continued"; uid: string }
  | { t: "limit"; uid: string; minutes: number | null } | { t: "signed-out"; reason: LogoutReason };

export function openChannel(): BroadcastChannel | null {
  try { return new BroadcastChannel("mavs-session"); } catch { return null; }
}
export function announce(m: TabMessage) { const c = openChannel(); c?.postMessage(m); c?.close(); }

let memory: Record<string, number> = {};
export function readTime(key: string): number {
  try { const n = Number(localStorage.getItem(key)); if (Number.isFinite(n) && n > 0) return n; } catch { /* storage blocked */ }
  return memory[key] ?? 0;
}
export function writeTime(key: string, at: number) {
  memory = { ...memory, [key]: at };
  try { localStorage.setItem(key, String(at)); } catch { /* storage blocked: this tab keeps its own time */ }
}

/** Is the session still valid? Asks the server. null = couldn't tell (offline). "POST" also records activity. */
export async function checkSession(method: "GET" | "POST", adminDefault = false): Promise<boolean | null> {
  try {
    const r = await fetch(ACTIVITY_URL, { method, cache: "no-store", redirect: "manual", credentials: "same-origin", ...(method === "POST" ? { body: JSON.stringify({ adminDefault }) } : {}) });
    // The proxy answers an ended session with a redirect to the sign-in page.
    if (r.type === "opaqueredirect" || r.status === 401) return false;
    return r.ok ? true : null;
  } catch { return null; }
}
