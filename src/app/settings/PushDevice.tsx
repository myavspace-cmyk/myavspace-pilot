"use client";
import { useEffect, useState } from "react";
import { pushState, turnOffPush, turnOnPush, type PushState } from "@/lib/push-client";

// Turns phone pings on or off for THIS device. The push address goes to /api/push with the person's own session.
// Pushes carry no content; see public/sw.js.
export default function PushDevice({ serviceOn }: { serviceOn: boolean }) {
  const [state, setState] = useState<PushState>("checking");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => { pushState().then(setState).catch(() => setState("unsupported")); }, []);

  const run = (fn: () => Promise<PushState>, fail: string) => async () => {
    setBusy(true); setErr("");
    try { setState(await fn()); } catch (e) { setErr((e as Error).message || fail); } finally { setBusy(false); }
  };
  const turnOn = run(turnOnPush, "Couldn't turn on phone alerts");
  const turnOff = run(turnOffPush, "Couldn't turn off phone alerts");

  const msg: Record<PushState, string> = {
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
