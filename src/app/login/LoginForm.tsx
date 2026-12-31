"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";

// Email + password sign-in with show/hide password and a loading state. "Email me a sign-in link" stays for members who never set a password.
type Action = (f: FormData) => void | Promise<void>;
const Mail = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect width="20" height="16" x="2" y="4" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></svg>;
const Lock = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>;
const Eye = ({ off }: { off: boolean }) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  {off ? <><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" /><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" /><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" /><path d="m2 2 20 20" /></>
    : <><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></>}</svg>;

function Submit({ link }: { link: Action }) {
  const { pending } = useFormStatus();
  const [via, setVia] = useState<"login" | "link">("login");
  return <>
    <button className="lg-btn lg-pri" disabled={pending} aria-busy={pending && via === "login"} onClick={() => setVia("login")} data-testid="login-submit">
      {pending && via === "login" ? <><span className="lg-spin" aria-hidden="true" />Signing in…</> : "LOGIN"}</button>
    <button className="lg-linkbtn" formAction={link} formNoValidate disabled={pending} onClick={() => setVia("link")} data-testid="login-magic">
      {pending && via === "link" ? "Sending your link…" : "Email me a sign-in link instead"}</button>
  </>;
}

export default function LoginForm({ email, login, link, from }: { email: string; login: Action; link: Action; from?: string }) {
  const [show, setShow] = useState(false);
  return (
    <form action={login} className="lg-form">
      {from && <input type="hidden" name="from" value={from} />}
      <label className="lg-label" htmlFor="lg-email"><Mail />Email</label>
      <input id="lg-email" className="lg-input" name="email" type="email" required autoComplete="username" inputMode="email" defaultValue={email} data-testid="login-email" />
      <label className="lg-label" htmlFor="lg-pw"><Lock />Password</label>
      <div className="lg-pw">
        <input id="lg-pw" className="lg-input" name="password" type={show ? "text" : "password"} required autoComplete="current-password" data-testid="login-password" />
        <button type="button" className="lg-eye" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}><Eye off={show} /></button>
      </div>
      <a href="/forgot-password" className="lg-forgot" data-testid="login-forgot">Forgot Password?</a>
      <Submit link={link} />
    </form>
  );
}
