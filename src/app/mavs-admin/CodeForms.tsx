"use client";
import { useEffect, useState } from "react";
import { browserClient } from "@/lib/supabase/browser";
import { finishAdminStep } from "./actions";

const codeInput = (code: string, set: (s: string) => void) => (
  <label className="f">6-digit code
    <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code}
      onChange={(e) => set(e.target.value.replace(/\D/g, "").slice(0, 6))} className="adm-code" data-testid="mfa-code" />
  </label>
);

// Verifies a code from the admin's authenticator app with Supabase Auth (raising this session to AAL2), then lets the server continue.
export function VerifyCode({ next, label }: { next: string; label: string }) {
  const [code, setCode] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const sb = browserClient();
    const { data: f, error: le } = await sb.auth.mfa.listFactors();
    const factor = f?.totp?.[0];
    if (le || !factor) { setErr("No authenticator is set up on this account."); setBusy(false); return; }
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (error) { setErr(/invalid|expired/i.test(error.message) ? "That code didn't work. Use the newest code in your app." : error.message); setBusy(false); setCode(""); return; }
    await finishAdminStep(next);
  }
  return (
    <form onSubmit={submit} className="grid" style={{ gap: 12 }} data-testid="mfa-verify">
      {err && <p className="flash err" role="alert">{err}</p>}
      {codeInput(code, setCode)}
      <button className="qz-btn pri adm-wide" disabled={busy || code.length !== 6}><span>{busy ? "Checking…" : label}</span></button>
    </form>
  );
}

// First-time authenticator setup: shows the QR code and the setup key, then checks the first code.
export function SetupAuthenticator({ next }: { next: string }) {
  const [qr, setQr] = useState(""); const [secret, setSecret] = useState(""); const [factorId, setFactorId] = useState("");
  const [code, setCode] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => {
    let off = false;
    (async () => {
      const sb = browserClient();
      // Clear any half-finished setup from an earlier visit.
      const { data: list } = await sb.auth.mfa.listFactors();
      for (const f of list?.all ?? []) if (f.status !== "verified") await sb.auth.mfa.unenroll({ factorId: f.id });
      const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: `MAVS Admin ${new Date().toISOString().slice(0, 16)}` });
      if (off) return;
      if (error || !data) { setErr(error?.message ?? "Couldn't start setup. Reload the page."); return; }
      setQr(data.totp.qr_code); setSecret(data.totp.secret); setFactorId(data.id);
    })();
    return () => { off = true; };
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const { error } = await browserClient().auth.mfa.challengeAndVerify({ factorId, code });
    if (error) { setErr("That code didn't work. Check the time on your phone and use the newest code."); setBusy(false); setCode(""); return; }
    await finishAdminStep(next);
  }
  return (
    <div className="grid" style={{ gap: 14 }}>
      {err && <p className="flash err" role="alert">{err}</p>}
      <ol className="adm-steps small">
        <li>Open an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, 1Password, Authy or similar).</li>
        <li>Scan this code, or type the setup key.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      <div className="adm-qr">{qr ? <img src={qr} alt="Authenticator setup QR code" width={180} height={180} /> : <span className="mut small">Preparing…</span>}</div>
      {secret && <p className="small" style={{ margin: 0 }}>Setup key: <code className="adm-key" data-testid="mfa-secret">{secret.match(/.{1,4}/g)?.join(" ")}</code></p>}
      <form onSubmit={submit} className="grid" style={{ gap: 12 }}>
        {codeInput(code, setCode)}
        <button className="qz-btn pri adm-wide" disabled={busy || !factorId || code.length !== 6}><span>{busy ? "Checking…" : "Turn on two-step sign-in"}</span></button>
      </form>
    </div>
  );
}
