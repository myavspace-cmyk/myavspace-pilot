import AuthShell, { loginLook } from "./AuthShell";
import LoginForm from "./LoginForm";
import { sendSignInLink, signInWithPassword, signInWithProvider } from "./actions";
import SignedOutNotice from "../SignedOutNotice";
import { logoutMessage } from "@/lib/auto-logout";
import { PROVIDERS, configuredProviders } from "@/lib/auth-providers";

export const metadata = { title: "Log in · MyAVSpace" };
export const dynamic = "force-dynamic";

// Official sign-in marks (Google "G", Apple, Microsoft), used as the providers' brand guidelines allow for sign-in buttons.
const MARK: Record<string, React.ReactNode> = {
  google: <svg width="24" height="24" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>,
  apple: <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="#fff"><path d="M16.37 12.62c-.03-2.66 2.17-3.94 2.27-4-1.24-1.81-3.17-2.06-3.85-2.09-1.64-.17-3.2.97-4.03.97-.83 0-2.11-.94-3.47-.92-1.79.03-3.43 1.04-4.35 2.63-1.86 3.22-.47 7.98 1.33 10.59.88 1.28 1.93 2.71 3.3 2.66 1.33-.05 1.83-.86 3.43-.86 1.6 0 2.05.86 3.45.83 1.43-.02 2.33-1.3 3.2-2.58 1.01-1.48 1.42-2.91 1.45-2.99-.03-.01-2.78-1.07-2.81-4.24zM13.73 4.79c.73-.89 1.23-2.12 1.09-3.35-1.05.04-2.33.7-3.08 1.58-.68.78-1.27 2.04-1.11 3.24 1.17.09 2.37-.6 3.1-1.47z"/></svg>,
  azure: <svg width="22" height="22" viewBox="0 0 23 23" aria-hidden="true"><path fill="#f35325" d="M1 1h10v10H1z"/><path fill="#81bc06" d="M12 1h10v10H12z"/><path fill="#05a6f0" d="M1 12h10v10H1z"/><path fill="#ffba08" d="M12 12h10v10H12z"/></svg>,
};

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [look, ready] = await Promise.all([loginLook(), configuredProviders()]);
  const social = PROVIDERS.filter((p) => look.providers?.[p.id] && ready[p.id]);
  return (
    <AuthShell look={{ ...look, slogan: "Your Crew. Your Shows. Your Space." }} heading={look.heading} subtitle={look.subtitle} showSlogan>
      <SignedOutNotice />
      {!sp.err && logoutMessage(sp.reason) && <p className="lg-msg lg-ok" role="status" data-testid="logged-out">{logoutMessage(sp.reason)}</p>}
      {sp.err && <p className="lg-msg lg-err" role="alert" data-testid="login-error">{sp.err}</p>}
      {sp.sent && <p className="lg-msg lg-ok" role="status">Check {sp.email} for a sign-in link. Open it in this same browser.</p>}
      <LoginForm email={sp.email ?? ""} login={signInWithPassword} link={sendSignInLink} />
      <a href="/signup" className="lg-btn lg-ghost" data-testid="to-signup">SIGN UP</a>
      {social.length > 0 && <>
        <div className="lg-or" role="separator"><span>OR</span></div>
        <div className="lg-social">{social.map((p) => <form key={p.id} action={signInWithProvider}><input type="hidden" name="provider" value={p.id} />
          <button className="lg-soc" aria-label={`Continue with ${p.label}`} title={`Continue with ${p.label}`} data-testid={`login-${p.id}`}>{MARK[p.id]}</button></form>)}</div>
      </>}
    </AuthShell>
  );
}
