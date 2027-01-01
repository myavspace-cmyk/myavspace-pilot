"use client";
// Auto logout after inactivity, and "You're still logged in" when the app is reopened with a valid session.
// Activity in any tab counts for all of them, and a logout in one tab takes the others to sign-in.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Brand } from "@/lib/brand";
import { signInPath, SIGN_IN_HANDOFF_COOKIE, type LogoutReason } from "@/lib/auto-logout";
import { ACTIVITY_URL, announce, checkSession, LAST_KEY, OPEN_KEY, openChannel, readTime, SEEN_KEY, SESSION_REOPEN_MS, writeTime, type TabMessage } from "@/lib/auto-logout-browser";
import "./auto-logout.css";
import CompanyLogoImages from "./CompanyLogoImages";

const WARN_MS = 60_000;          // "Are you still there?" shows for the last minute
const PING_MS = 60_000;          // activity is reported to the server at most once a minute

export type SessionBrand = Pick<Brand, "kind" | "name" | "logoUrl" | "logoDarkUrl">;

function SessionIdentity({ brand }: { brand: SessionBrand }) {
  const [failed, setFailed] = useState(false);
  const initials = brand.name.trim().split(/\s+/).slice(0, 2).map(w => Array.from(w)[0] ?? "").join("").toUpperCase();
  return <div className="al-brand" data-testid="session-brand">
    {brand.kind === "platform" ? <span className="al-brand-platform" role="img" aria-label={brand.name} />
      : brand.logoUrl && !failed ? brand.logoDarkUrl ?
        <CompanyLogoImages light={brand.logoUrl} dark={brand.logoDarkUrl} name={brand.name} imageClass="al-brand-image" onError={() => setFailed(true)} />
        // eslint-disable-next-line @next/next/no-img-element -- membership-checked company logo
        : <img className="al-brand-image" src={brand.logoUrl} alt={brand.name} onError={() => setFailed(true)} />
        : <span className="al-brand-initials" role="img" aria-label={brand.name}>{initials || "?"}</span>}
  </div>;
}

type Mode = null | "reopen" | "warn" | "ending";
let lastPing = 0;

const confirmed = (uid: string) => { try { return sessionStorage.getItem(OPEN_KEY) === uid; } catch { return true; } };
const confirmVisit = (uid: string) => { try { sessionStorage.setItem(OPEN_KEY, uid); } catch { /* storage blocked */ } };
const toSignIn = (reason: LogoutReason) => window.location.replace(signInPath(location.pathname, location.search, reason));

export default function AutoLogout({ uid, minutes, admin, fresh, brand = { kind: "platform", name: "MyAVSpace", logoUrl: null } }: { uid: string; minutes: number | null; admin: boolean; fresh: boolean; brand?: SessionBrand }) {
  const [limit, setLimit] = useState(minutes);
  const [reopen, setReopen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [expired, setExpired] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [idle, setIdle] = useState<"warn" | "ending" | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const stay = useRef<() => void>(() => {});
  const dlg = useRef<HTMLDialogElement>(null);
  const mode: Mode = idle ?? (reopen ? "reopen" : null);
  useEffect(() => setLimit(minutes), [minutes]);

  // Reopening the app: ask once per visit, unless the person just signed in or the app is already open in another tab.
  useEffect(() => {
    let cancelled = false;
    let answered = false;
    const launched = new URLSearchParams(location.search).get("app_launch") === "1";
    setHydrated(true);
    if (fresh) document.cookie = `${SIGN_IN_HANDOFF_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
    document.documentElement.removeAttribute("data-session-launch");
    const seen = () => writeTime(SEEN_KEY, Date.now());
    const hidden = () => { if (document.visibilityState === "hidden") seen(); };
    if (!launched && (fresh || (confirmed(uid) && Date.now() - readTime(SEEN_KEY) < SESSION_REOPEN_MS))) confirmVisit(uid);
    else {
      try { sessionStorage.removeItem(OPEN_KEY); } catch { /* storage blocked */ }
      // Show the card immediately. A restored page can outlive its session, so verify in the background.
      setReopen(true);
      void checkSession("GET").then(ok => {
        if (!cancelled && !answered) { setExpired(ok === false); setUncertain(ok === null); }
      });
    }
    const ch = openChannel();
    if (ch) {
      ch.onmessage = (e: MessageEvent<TabMessage>) => {
        const m = e.data;
        if (m.t === "signed-out") { void checkSession("GET").then((ok) => { if (ok === false) toSignIn(m.reason); }); return; }
        if (m.uid !== uid) return;
        if (m.t === "hello" && confirmed(uid)) ch.postMessage({ t: "here", uid } satisfies TabMessage);
        if (!launched && (m.t === "here" || m.t === "continued")) { answered = true; confirmVisit(uid); setReopen(false); }
        if (m.t === "limit") setLimit(m.minutes);
      };
      ch.postMessage({ t: "hello", uid } satisfies TabMessage);
    }
    seen();
    // A page brought back by the Back button may be from before a logout.
    const back = (e: PageTransitionEvent) => { if (e.persisted) void checkSession("GET").then((ok) => { if (ok === false) toSignIn("signed-out"); }); };
    window.addEventListener("pagehide", seen); window.addEventListener("pageshow", back); document.addEventListener("visibilitychange", hidden);
    return () => { cancelled = true; ch?.close(); seen();
      window.removeEventListener("pagehide", seen); window.removeEventListener("pageshow", back); document.removeEventListener("visibilitychange", hidden); };
  }, [uid, fresh]);

  // Inactivity.
  useEffect(() => {
    if (!limit) { setIdle(null); return; }
    const max = limit * 60_000;
    let ended = false; let warned = false; let trailing: ReturnType<typeof setTimeout> | undefined;
    const end = async () => {
      if (ended) return;
      ended = true; clearTimeout(trailing); setIdle("ending");
      // If this can't reach the server (offline), the proxy ends the session on the next request instead.
      try { await fetch("/auth/signout?reason=inactive", { method: "POST", redirect: "manual", credentials: "same-origin" }); } catch { /* offline */ }
      announce({ t: "signed-out", reason: "inactive" });
      toSignIn("inactive");
    };
    const ping = () => {
      clearTimeout(trailing); trailing = undefined; lastPing = Date.now();
      void checkSession("POST", admin).then((ok) => { if (ok === false && !ended) { ended = true; toSignIn("inactive"); } });
    };
    const active = () => {
      if (ended) return;
      warned = false;
      const now = Date.now();
      // Waking a sleeping device: the first touch must not count if the time had already run out.
      if (now - readTime(LAST_KEY) >= max) { void end(); return; }
      writeTime(LAST_KEY, now); setIdle(null);
      const wait = PING_MS - (now - lastPing);
      if (wait <= 0) ping(); else trailing ??= setTimeout(ping, wait);
    };
    const check = () => {
      if (ended) return;
      const gone = Date.now() - readTime(LAST_KEY);
      if (gone >= max) { void end(); return; }
      warned = gone >= max - WARN_MS; setIdle(warned ? "warn" : null);
    };
    // While the warning shows, only answering it (here or in another tab) counts: otherwise moving the mouse toward
    // the button would close it, and the click would land on the page underneath.
    const used = () => { if (!warned) active(); };
    const visible = () => { if (document.visibilityState === "visible") check(); };
    // Leaving the page with activity not yet reported.
    const leave = () => { if (trailing && !ended) { clearTimeout(trailing); trailing = undefined; lastPing = Date.now(); navigator.sendBeacon?.(ACTIVITY_URL, JSON.stringify({ adminDefault: admin })); } };
    stay.current = active;
    // Opening a page is activity. The server has just let this one through, so the session was still within its time.
    writeTime(LAST_KEY, Date.now()); active();
    const t = setInterval(check, 5_000);
    const ev = ["pointerdown", "pointermove", "keydown", "scroll", "touchstart"] as const;
    ev.forEach((e) => window.addEventListener(e, used, { passive: true, capture: true }));
    document.addEventListener("visibilitychange", visible); window.addEventListener("focus", check); window.addEventListener("pagehide", leave);
    return () => { clearInterval(t); leave(); ev.forEach((e) => window.removeEventListener(e, used, { capture: true }));
      document.removeEventListener("visibilitychange", visible); window.removeEventListener("focus", check); window.removeEventListener("pagehide", leave); };
  }, [limit, admin]);

  useEffect(() => { const d = dlg.current; if (!d) return; if (mode && !d.open) d.showModal(); if (!mode && d.open) d.close(); }, [mode]);

  const proceed = useCallback(async () => {
    setBusy(true); setErr("");
    const ok = await checkSession("POST", admin);
    setBusy(false);
    if (ok === false) { setExpired(true); return; }
    if (ok === null) { setUncertain(true); setErr("Couldn't verify your session. Check your connection and try again."); return; }
    const url = new URL(window.location.href);
    if (url.searchParams.has("app_launch")) {
      url.searchParams.delete("app_launch"); window.history.replaceState(window.history.state, "", url);
    }
    confirmVisit(uid); announce({ t: "continued", uid }); setReopen(false);
  }, [uid, admin]);

  return (<>
    {/* Server-rendered first paint. The head script only reveals this for a returning visit. */}
    {!hydrated && !fresh && <div className="al-launch" role="dialog" aria-modal="true" aria-labelledby="al-launch-h">
      <div className="box al-card">
        <SessionIdentity brand={brand} />
        <h2 id="al-launch-h">You&apos;re still logged in</h2>
        <p className="small mut">Continue where you left off, or log out if you’re done on this device.</p>
        <div className="al-act">
          <button type="button" className="btn pri" onClick={() => void proceed()}>Continue session</button>
          <form action="/auth/signout" method="post"><button className="btn">Log out</button></form>
        </div>
      </div>
    </div>}
    <dialog ref={dlg} className={`al-dlg${mode === "warn" ? " al-warn" : ""}`} aria-labelledby="al-h" onCancel={(e) => { e.preventDefault(); if (mode === "warn") stay.current(); }}>
      {mode && <div className="box al-card" data-testid={`session-${mode}`}>
        {mode === "reopen" && <>
          <SessionIdentity key={brand.kind + ":" + (brand.logoUrl ?? brand.name)} brand={brand} />
          {expired ? <h2 id="al-h">Session ended</h2> : uncertain ? <h2 id="al-h">Check your session</h2> : <h2 id="al-h">You&apos;re still logged in</h2>}
          <p className="small mut">{expired ? "Your session is no longer available. Log in again to continue." : uncertain ? "We couldn’t verify your session. Try again when you have a connection." : "Continue where you left off, or log out if you’re done on this device."}</p>
          {err && <p className="flash err" role="alert">{err}</p>}
          <div className="al-act">
            {expired ? <button type="button" className="btn pri" autoFocus onClick={() => toSignIn("signed-out")}>Log in</button> : <>
              <button type="button" className="btn pri" autoFocus disabled={busy} onClick={() => void proceed()} data-testid="session-continue">Continue session</button>
              <form action="/auth/signout" method="post"><button className="btn" data-testid="session-logout">Log out</button></form>
            </>}
          </div></>}
        {mode === "warn" && <>
          <h2 id="al-h">Are you still there?</h2>
          <p className="small mut" role="alert">You&apos;ll be logged out within a minute because there&apos;s been no activity. Unsaved changes will be lost.</p>
          <div className="al-act"><button type="button" className="btn pri" autoFocus onClick={() => stay.current()} data-testid="session-stay">Stay logged in</button></div></>}
        {mode === "ending" && <><h2 id="al-h">Logging you out</h2><p className="small mut" role="status">There was no activity for a while.</p></>}
      </div>}
    </dialog>
  </>);
}
