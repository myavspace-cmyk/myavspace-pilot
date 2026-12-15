import { featureOn } from "@/lib/flags";
// Offline show-day access is available only when BOTH its switch is on and the content security policy is enforced
// (owner decision: CSP enforcement before offline activation). Either missing -> the endpoints don't exist (404).
export function offlineEnabled(): boolean {
  return featureOn("offline_showday") && process.env.MAVS_CSP === "enforce";
}
// Per-instance, per-user request cap (see the design's known limitations: instances are independent).
export function createUserLimiter(perMinute = 6) {
  const m = new Map<string, { t: number; n: number }>();
  return (user: string, now = Date.now()) => {
    const c = m.get(user); if (!c || now - c.t >= 60_000) { if (m.size > 5000) m.clear(); m.set(user, { t: now, n: 1 }); return true; }
    if (c.n >= perMinute) return false; c.n++; return true;
  };
}
