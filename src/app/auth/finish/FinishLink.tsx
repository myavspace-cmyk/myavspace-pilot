"use client";
import { useEffect, useRef, useState } from "react";
import { checkEmailLink, continueFromLink } from "./actions";

type Tokens = { access: string; refresh: string; type: string };
const EXPIRED = "That link expired or was already used. If you just signed up, log in with your password to finish.";

// The link's keys arrive after the # in the address, which only the browser can see. They are taken out of the address bar
// at once. Nobody is signed in until they press Continue, so a link someone else sent can't quietly switch accounts.
export default function FinishLink() {
  const [tokens, setTokens] = useState<Tokens | null>(null);
  const [who, setWho] = useState<{ email: string; current: string | null } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const h = new URLSearchParams(window.location.hash.slice(1));
    window.history.replaceState(null, "", window.location.pathname);
    const t = { access: h.get("access_token") ?? "", refresh: h.get("refresh_token") ?? "", type: h.get("type") ?? "" };
    (t.access && t.refresh ? checkEmailLink(t.access) : Promise.resolve(null))
      .then((r) => { if (r) { setTokens(t); setWho(r); } else setErr(EXPIRED); })
      .catch(() => setErr("We couldn't check that link. Try opening it again."));
  }, []);
  const go = async () => {
    if (!tokens) return;
    setBusy(true); setErr("");
    try {
      const r = await continueFromLink(tokens.access, tokens.refresh, tokens.type);
      if (r?.error) { setErr(r.error); setBusy(false); }
    } catch (e) {
      if (String((e as { digest?: string })?.digest ?? "").startsWith("NEXT_REDIRECT")) throw e;
      setErr("That didn't work. Try again."); setBusy(false);
    }
  };
  return (<>
    {err && <p className="lg-msg lg-err" role="alert">{err}</p>}
    {who ? <>
      <p className="lg-msg" data-testid="finish-who">Continue as <b>{who.email}</b>?{who.current && who.current !== who.email ? ` This signs ${who.current} out of this browser.` : ""}</p>
      <button type="button" className="lg-btn lg-pri" onClick={go} disabled={busy} data-testid="finish-continue">{busy ? "ONE MOMENT…" : "CONTINUE"}</button>
    </> : !err && <p className="lg-msg" role="status">Checking your link…</p>}
    <a href="/login" className="lg-btn lg-ghost">GO TO LOG IN</a>
  </>);
}
