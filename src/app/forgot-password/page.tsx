import AuthShell, { loginLook } from "../login/AuthShell";
import { requestPasswordReset } from "../login/actions";

export const metadata = { title: "Reset your password · MyAVSpace" };
export const dynamic = "force-dynamic";

// Forgot password: emails a reset link (Supabase password recovery). The answer is the same whether or not the email has an account.
export default async function ForgotPassword({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const look = await loginLook();
  return (
    <AuthShell look={look} heading="Reset your password" subtitle="We'll email you a link to choose a new one.">
      {sp.err && <p className="lg-msg lg-err" role="alert">{sp.err}</p>}
      {sp.sent ? <p className="lg-msg lg-ok" role="status" data-testid="reset-sent">If {sp.email} has a MyAVSpace account, a reset link is on its way. Open it in this same browser. It can take a few minutes.</p>
        : <form action={requestPasswordReset} className="lg-form">
          <label className="lg-label" htmlFor="fp-email">Email</label>
          <input id="fp-email" className="lg-input" name="email" type="email" required autoComplete="username" defaultValue={sp.email ?? ""} />
          <button className="lg-btn lg-pri">SEND RESET LINK</button>
        </form>}
      <a href="/login" className="lg-btn lg-ghost">BACK TO LOG IN</a>
    </AuthShell>
  );
}
