"use client";
// Settings > Auto logout after inactivity: saved as soon as it is picked, like Appearance. Kept on this device.
import { useState, useTransition } from "react";
import { AUTO_LOGOUT_LABEL, choicesFor, savedMinutes, type AutoLogoutChoice } from "@/lib/auto-logout";
import { announce } from "@/lib/auto-logout-browser";
import { setAutoLogout } from "./actions";

export default function AutoLogoutPicker({ initial, uid, offAllowed }: { initial: AutoLogoutChoice; uid: string; offAllowed: boolean }) {
  const [choice, setChoice] = useState(initial);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const pick = (c: AutoLogoutChoice) => {
    const before = choice;
    setChoice(c); setMsg(""); setErr("");
    start(async () => {
      const r = await setAutoLogout(c).catch(() => ({ ok: false as const, error: "That didn't save. Check your connection and try again." }));
      if (!r.ok) { setChoice(before); setErr(r.error); return; }
      announce({ t: "limit", uid, minutes: savedMinutes(c) });
      setMsg(c === "off" ? "Auto logout is off on this device." : `Saved. You'll be logged out after ${AUTO_LOGOUT_LABEL[c]} without activity on this device.`);
    });
  };
  return (
    <div className="box" id="auto-logout" role="radiogroup" aria-labelledby="auto-logout-h" style={{ alignSelf: "start" }} data-testid="auto-logout">
      <div className="bh"><h2 id="auto-logout-h">Auto logout after inactivity</h2></div>
      <p className="small mut" style={{ marginTop: 0 }}>Logs you out on this device when you haven&apos;t used MyAVSpace for this long. Your other devices stay logged in.</p>
      <div className="list">{choicesFor(offAllowed).map((c) => (
        <label key={c} className="hrow" style={{ cursor: "pointer" }}>
          <span className="row"><input type="radio" name="auto_logout" value={c} checked={choice === c} disabled={pending} onChange={() => pick(c)} style={{ width: "auto" }} data-testid={`auto-logout-${c}`} /><b>{AUTO_LOGOUT_LABEL[c]}</b></span>
        </label>
      ))}</div>
      {!offAllowed && <p className="small mut" style={{ marginTop: 10 }}>Off isn&apos;t available for administrator accounts. Admin pages still lock after 15 minutes without activity, whatever you choose here.</p>}
      {err && <p className="flash err" role="alert">{err}</p>}
      <p className="small mut" aria-live="polite" aria-atomic="true" data-testid="auto-logout-saved" style={{ marginTop: 10, minHeight: "1.2em" }}>{msg}</p>
    </div>
  );
}
