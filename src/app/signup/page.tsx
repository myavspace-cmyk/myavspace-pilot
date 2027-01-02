import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { submitSignup } from "./actions";

export const metadata = { title: "Join · MyAVSpace" };

const KINDS: [string, string, string][] = [
  ["company", "My company is new to MyAVSpace", "Event planner, production company or labor company. Your company is set up right away and you're its admin."],
  ["join", "I'm joining my company", "Your company already uses MyAVSpace. Your account is ready right away; you see the company's shows once one of its admins confirms you."],
  ["freelancer", "I'm a freelance technician", "Your account is ready right away. Labor and production companies can find you and add you to their crew lists."],
];
const CKIND: [string, string][] = [["planner", "Event planner"], ["production", "AV production company"], ["labor", "Labor / crew company"]];

export default async function Signup({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const kind = KINDS.some(([k]) => k === sp.kind) ? sp.kind! : "";
  if (sp.sent) {
    return (
      <div className="auth"><div className="box">
        <div className="logo"><i></i>MyAVSpace</div>
        <h2 style={{ marginTop: 8 }}>Check your email</h2>
        <p className="small" data-testid="signup-sent">{sp.mail === "0"
          ? "You're all set, but we couldn't send your sign-in link just now. Use \"Email me a sign-in link\" on the sign-in page in a few minutes."
          : "We sent you a link to confirm your email. Open it on any device, then enter your password to finish."}
          {sp.kind === "join" ? " You'll see your company's shows once one of its admins confirms you." : ""}</p>
        <p><Link href="/login" className="btn">Go to sign in</Link></p>
      </div></div>);
  }
  // Platform Settings > Registration: paused, or limited to some account types (the database enforces it too).
  const { data: pubData } = await (await createClient()).rpc("platform_public");
  const pub = (pubData ?? { registration_open: true, registration_types: ["freelancer", "planner", "production", "labor"] }) as
    { registration_open: boolean; registration_types: string[]; registration_closed_message: string | null; support_email: string | null };
  if (!pub.registration_open) {
    return (
      <div className="auth"><div className="box">
        <div className="logo"><i></i>MyAVSpace</div>
        <h2 style={{ marginTop: 8 }}>Sign-ups are paused</h2>
        <p data-testid="signup-closed">{pub.registration_closed_message || "New sign-ups are paused for now."}</p>
        {pub.support_email && <p className="small">Questions? <a href={`mailto:${pub.support_email}`}>{pub.support_email}</a></p>}
        <p>Already have an account? <Link href="/login" className="btn">Sign in</Link></p>
      </div></div>);
  }
  const ckinds = CKIND.filter(([v]) => pub.registration_types.includes(v));
  const kinds = KINDS.filter(([k]) => k === "join" || (k === "freelancer" ? pub.registration_types.includes("freelancer") : ckinds.length > 0));
  // Company search for "join" (server-side, at least 3 letters)
  const q = (sp.q ?? "").trim();
  const matches = kind === "join" && q.length >= 3
    ? (((await (await createClient()).rpc("signup_company_search", { p_q: q })).data ?? []) as { org_id: string; name: string; kind: string; coverage: string | null }[])
    : [];
  const ck = Object.fromEntries(CKIND);
  const keep = (k: string) => sp[k] ?? "";

  return (
    <div className="auth"><div className="box" style={{ maxWidth: 560 }}>
      <div className="logo"><i></i>MyAVSpace</div>
      <h2 style={{ marginTop: 8 }}>Join MyAVSpace</h2>
      <p className="mut small" style={{ margin: "6px 0 14px" }}>Already have an account? <Link href="/login">Sign in</Link>.</p>
      {sp.err && <p className="flash err" role="alert" data-testid="signup-err">{sp.err}</p>}

      <div className="list" style={{ marginBottom: 14 }}>{kinds.map(([k, label, hint]) => (
        <Link key={k} href={`/signup?kind=${k}`} className="hrow" style={{ textDecoration: "none", color: "inherit", fontWeight: kind === k ? 700 : 400, borderLeft: kind === k ? "3px solid var(--blue)" : "3px solid transparent", paddingLeft: 8 }} data-testid={`signup-kind-${k}`}>
          <span>{label}<div className="small mut" style={{ fontWeight: 400 }}>{hint}</div></span><span>{kind === k ? "✓" : "→"}</span></Link>))}</div>

      {kind === "join" && (
        <form method="get" action="/signup" className="row" style={{ gap: 6, marginBottom: 10 }}>
          <input type="hidden" name="kind" value="join" />
          {["name", "email", "phone", "city", "note"].map((k) => <input key={k} type="hidden" name={k} value={keep(k)} />)}
          <label className="f" style={{ flex: 1 }}>Find your company<input name="q" defaultValue={q} minLength={3} placeholder="At least 3 letters" data-testid="signup-q" /></label>
          <button className="btn" style={{ alignSelf: "end" }}>Search</button>
        </form>)}

      {kind && (kind !== "join" || matches.length > 0) && (
        <form action={submitSignup} className="grid" style={{ gap: 10 }} data-testid="signup-form">
          <input type="hidden" name="kind" value={kind} /><input type="hidden" name="q" value={q} />
          <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: -9999, width: 1, height: 1 }} />
          {kind === "join" && (
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className="small"><b>Your company</b></legend>
              {matches.map((m) => (
                <label key={m.org_id} className="chk small" style={{ marginTop: 4 }}><input type="radio" name="org" value={m.org_id} required defaultChecked={keep("org") === m.org_id || matches.length === 1} />
                  <span>{m.name} <span className="mut">· {ck[m.kind] ?? m.kind}{m.coverage ? ` · ${m.coverage}` : ""}</span></span></label>))}
            </fieldset>)}
          {kind === "company" && <>
            <label className="f">Company name<input name="company" required maxLength={160} defaultValue={keep("company")} data-testid="signup-company" /></label>
            <label className="f">Company type<select name="ckind" required defaultValue={keep("ckind")} data-testid="signup-ckind"><option value="">Choose…</option>{ckinds.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          </>}
          <label className="f">Your full name<input name="name" required maxLength={120} autoComplete="name" defaultValue={keep("name")} data-testid="signup-name" /></label>
          <label className="f">Work email<input name="email" type="email" required maxLength={254} autoComplete="email" defaultValue={keep("email")} data-testid="signup-email" /></label>
          <div className="row" style={{ gap: 8 }}>
            <label className="f" style={{ flex: 1 }}>Phone (optional)<input name="phone" maxLength={40} autoComplete="tel" defaultValue={keep("phone")} /></label>
            <label className="f" style={{ flex: 1 }}>City<input name="city" maxLength={120} defaultValue={keep("city")} /></label></div>
          <label className="f">{kind === "freelancer" ? "Your positions and experience" : kind === "company" ? "What your company does" : "Note for your admins (optional)"}<textarea name="note" rows={3} maxLength={1000} defaultValue={keep("note")} placeholder={kind === "freelancer" ? "e.g. A1 and V1, 8 years, Chicago and Milwaukee" : ""} /></label>
          <label className="f">Password<input name="password" type="password" required minLength={8} autoComplete="new-password" /></label>
          <label className="f">Confirm password<input name="password2" type="password" required minLength={8} autoComplete="new-password" /></label>
          <button className="btn pri" data-testid="signup-submit">Send request</button>
        </form>)}
      {kind === "join" && q.length >= 3 && matches.length === 0 && <p className="small mut" data-testid="signup-nomatch">No company matches “{q}”. Check the spelling, or choose “My company is new to MyAVSpace”.</p>}
      <p className="note">We use your email only to sign you in and for messages about your account.</p>
    </div></div>);
}
