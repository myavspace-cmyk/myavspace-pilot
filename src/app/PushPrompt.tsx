"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { pushState, turnOnPush, type PushState } from "@/lib/push-client";

// Home-page card that offers urgent phone alerts to anyone signed in whose device doesn't have them yet.
// Browsers require the person's own tap to allow notifications, so this is the one-tap version of "on by default".
// Everyone's level already defaults to urgent only, with quiet hours 22:00-07:00 (push_prefs defaults).
// Hidden when alerts are on, unsupported, blocked, or after "Not now" on this device (remembered for 30 days).
const DISMISS = "mavs-push-prompt-dismissed";
const DAYS = 30;

function dismissedRecently() {
  try { const t = Number(localStorage.getItem(DISMISS) || 0); return t > 0 && Date.now() - t < DAYS * 864e5; } catch { return false; }
}

export default function PushPrompt() {
  const [state, setState] = useState<PushState>("checking");
  const [hidden, setHidden] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (dismissedRecently()) return;
    pushState().then((s) => { setState(s); setHidden(!(s === "off" || s === "needs-install")); }).catch(() => {});
  }, []);

  const notNow = () => { try { localStorage.setItem(DISMISS, String(Date.now())); } catch { /* private mode: hide for this visit only */ } setHidden(true); };
  const turnOn = async () => {
    setBusy(true); setErr("");
    try {
      const s = await turnOnPush();
      if (s === "on") setDone(true); else { setState(s); if (s === "blocked") setHidden(true); }
    } catch (e) { setErr((e as Error).message || "Couldn't turn on alerts"); }
    finally { setBusy(false); }
  };

  if (done) {
    return (
      <section className="box sec" data-testid="push-prompt" role="status">
        <b>Urgent alerts are on for this device.</b>
        <div className="small mut">Change what pings and your quiet hours any time in <Link href="/settings#alerts">Settings</Link>.</div>
      </section>
    );
  }
  if (hidden) return null;
  return (
    <section className="box sec" data-testid="push-prompt">
      <div className="bh"><h2 style={{ margin: 0 }}>Get urgent alerts on this phone</h2></div>
      <p className="small" style={{ marginTop: 6 }}>
        A ping like a text for call-time and schedule changes, cancellations, new booking offers and check-in reminders.
        Urgent changes can come at any hour. Free; choose what pings and set quiet hours any time in Settings.
      </p>
      {state === "needs-install" ? (
        <p className="small" data-testid="push-prompt-ios">On iPhone or iPad: tap <b>Share</b>, then <b>Add to Home Screen</b>, open MyAVSpace from the new icon, and this button appears.</p>
      ) : (
        <button type="button" className="btn pri" onClick={turnOn} disabled={busy} data-testid="push-prompt-on">{busy ? "Turning on…" : "Turn on urgent alerts"}</button>
      )}
      <button type="button" className="btn" onClick={notNow} style={{ marginLeft: 8 }} data-testid="push-prompt-later">Not now</button>
      {err && <p className="small err" role="alert">{err}</p>}
    </section>
  );
}
