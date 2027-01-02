import Link from "next/link";
import { redirect } from "next/navigation";
import AuthShell, { loginLook } from "../login/AuthShell";
import { sendVerificationCode, verifyEmailCode } from "./actions";
import { createClient } from "@/lib/supabase/server";
import { isEmailVerified } from "@/lib/email-verification";

export const metadata = { title: "Verify your email · MyAVSpace" };
export const dynamic = "force-dynamic";

// Basic use works before this. Joining companies, gigs, jobs, offers, pay, the directory and admin invites need it.
export default async function VerifyEmail({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect("/login");
  const look = await loginLook();
  if (await isEmailVerified(sb)) {
    return (
      <AuthShell look={look} heading="Your email is verified" subtitle={user.email ?? ""}>
        <p className="lg-msg" data-testid="verify-done">You have full access.</p>
        <p><Link href="/" className="lg-btn lg-pri">Continue</Link></p>
      </AuthShell>);
  }
  return (
    <AuthShell look={look} heading="Verify your email" subtitle={`We email a link to ${user.email}`}>
      {sp.err && <p className="lg-msg lg-err" role="alert">{sp.err}</p>}
      {sp.sent && !sp.err && <p className="lg-msg" role="status">Email sent. Open the link in it on any device. It may take a minute to arrive; check spam too.</p>}
      <p className="lg-msg">You can use your profile and browse now. Verify to open your company, join companies, apply to gigs, see pay and receive offers.</p>
      <form action={sendVerificationCode} className="lg-form">
        <button className="lg-btn lg-pri" data-testid="verify-send">{sp.sent ? "SEND ANOTHER EMAIL" : "EMAIL ME A LINK"}</button>
      </form>
      <details>
        <summary className="small">My email has a code instead</summary>
        <p className="small">Never share this code with anyone.</p>
        <form action={verifyEmailCode} className="lg-form" data-testid="verify-form">
          <label className="lg-label" htmlFor="vcode">Code from the email</label>
          <input id="vcode" className="lg-input" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,12}" required />
          <label className="lg-label" htmlFor="vpw">Your password</label>
          <input id="vpw" className="lg-input" name="password" type="password" autoComplete="current-password" required />
          <button className="lg-btn">VERIFY</button>
        </form>
      </details>
      <p><Link href="/" className="lg-btn lg-ghost">NOT NOW</Link></p>
      <p className="small">Didn&apos;t create this account? <Link href="/forgot-password">Reset the password</Link> from your inbox to take it over.</p>
    </AuthShell>
  );
}
