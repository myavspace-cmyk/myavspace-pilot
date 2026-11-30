import { sendSignInLink, signInWithPassword } from "./actions";

export const metadata = { title: "Sign in · MyAVSpace pilot" };

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <main className="auth">
      <div className="card auth-card">
        <div className="brand">MyAVSpace <span className="pill">Pilot</span></div>
        <p className="muted">Invite-only. Use the email your company admin invited.</p>
        {sp.err && <p className="alert" role="alert">{sp.err}</p>}
        {sp.sent && <p className="ok" role="status">Check {sp.email} for a sign-in link. Open it in this same browser.</p>}
        <form action={sendSignInLink} className="stack">
          <label>Email<input name="email" type="email" required defaultValue={sp.email ?? ""} autoComplete="email" /></label>
          <button className="btn primary">Email me a sign-in link</button>
        </form>
        <details className="pw">
          <summary>Sign in with a password</summary>
          <form action={signInWithPassword} className="stack">
            <label>Email<input name="email" type="email" required defaultValue={sp.email ?? ""} autoComplete="username" /></label>
            <label>Password<input name="password" type="password" required autoComplete="current-password" /></label>
            <button className="btn">Sign in</button>
          </form>
        </details>
        <p className="tiny muted">There is no public sign-up. All event data in this pilot is fictional.</p>
      </div>
    </main>
  );
}
