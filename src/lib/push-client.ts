// Browser-side helpers for phone alerts (Web Push), shared by Settings and the home-page prompt.
// Pushes carry no content; see public/sw.js and supabase/migrations/20261229010000_push_notifications.sql.
export type PushState = "checking" | "unsupported" | "needs-install" | "blocked" | "off" | "on" | "no-key";

export const pushKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

const toBytes = (b64u: string) => {
  const s = atob(b64u.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64u.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
export const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const label = () => (isIos() ? "iPhone or iPad" : /Android/.test(navigator.userAgent) ? "Android" : "This computer");

async function post(action: "subscribe" | "unsubscribe", endpoint: string) {
  const r = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, endpoint, label: label() }) });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || "Couldn't save this device");
}

// What this device can do right now. Never asks for permission.
export async function pushState(): Promise<PushState> {
  if (!pushKey) return "no-key";
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return "unsupported";
  if (!("PushManager" in window) || !("Notification" in window)) return isIos() && !standalone() ? "needs-install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.register("/sw.js");
  const sub = await reg.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}

// Asks the browser for permission (must run from a tap), then registers this device.
export async function turnOnPush(): Promise<PushState> {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "blocked" : "off";
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(pushKey) }));
  await post("subscribe", sub.endpoint);
  return "on";
}

export async function turnOffPush(): Promise<PushState> {
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { await post("unsubscribe", sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
  return "off";
}
