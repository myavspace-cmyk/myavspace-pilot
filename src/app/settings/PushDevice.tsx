"use client";
import { useEffect, useState } from "react";

// Turns phone pings on or off for THIS device. The push address goes to /api/push with the person's own session.
// Pushes carry no content; see public/sw.js.
type State = "checking" | "unsupported" | "needs-install" | "blocked" | "off" | "on" | "no-key";

const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const toBytes = (b64u: string) => {
  const s = atob(b64u.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64u.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const label = () => (isIos() ? "iPhone or iPad" : /Android/.test(navigator.userAgent) ? "Android" : "This computer");

async function post(action: "subscribe" | "unsubscribe", endpoint: string) {
  const r = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, endpoint, label: label() }) });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || "Couldn't save this device");
}

export default function PushDevice({ serviceOn }: { serviceOn: boolean }) {
  const [state, setState] = useState<State>("checking");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    (async () => {
      if (!key) return setState("no-key");
      if (!("serviceWorker" in navigator) || !window.isSecureContext) return setState("unsupported");
      if (!("PushManager" in window) || !("Notification" in window)) return setState(isIos() && !standalone() ? "needs-install" : "unsupported");
      if (Notification.permission === "denied") return setState("blocked");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.getSubscription();
      setState(sub && Notification.permission === "granted" ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  const turnOn = async () => {
    setBusy(true); setErr("");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "blocked" : "off"); return; }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) }));
      await post("subscribe", sub.endpoint);
      setState("on");
    } catch (e) { setErr((e as Error).message || "Couldn't turn on phone alerts"); }
    finally { setBusy(false); }
  };

  const turnOff = async () => {
    setBusy(true); setErr("");
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await post("unsubscribe", sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
      setState("off");
    } catch (e) { setErr((e as Error).message || "Couldn't turn off phone alerts"); }
    finally { setBusy(false); }
  };

  const msg: Record<State, string> = {
    checking: "Checking this device…",
    unsupported: "This browser can't show phone alerts. Try Chrome on Android, or Safari on iPhone after adding MyAVSpace to your Home Screen.",
    "needs-install": "On iPhone and iPad, add MyAVSpace to your Home Screen first (Share, then Add to Home Screen), open it from there, and come back here.",
    blocked: "Notifications are blocked for MyAVSpace in this browser. Allow them in the browser or phone settings, then reload this page.",
    off: "Phone alerts are off on this device.",
    on: "Phone alerts are on for this device. They use your phone's normal notification sound; silent mode and Do Not Disturb still apply.",
    "no-key": "Phone alerts haven't been set up for MyAVSpace yet.",
  };
  return (
    <div data-testid="push-device">
      <p className="small" style={{ marginTop: 0 }} role="status">{msg[state]}</p>
      {!serviceOn && (state === "on" || state === "off") && <p className="small mut">Alerts start once the MyAVSpace team switches phone alerts on.</p>}
      {state === "off" && <button type="button" className="btn pri" onClick={turnOn} disabled={busy} data-testid="push-on">{busy ? "Turning on…" : "Turn on phone alerts"}</button>}
      {state === "on" && <button type="button" className="btn" onClick={turnOff} disabled={busy} data-testid="push-off">{busy ? "Turning off…" : "Turn off on this device"}</button>}
      {err && <p className="small err" role="alert">{err}</p>}
    </div>
  );
}
