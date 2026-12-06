import { sendSignInLink, signInWithPassword } from "./actions";

export const metadata = { title: "Sign in · MyAVSpace pilot" };

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <div className="auth">
      <div className="box">
        <div className="logo"><i></i>MyAVSpace <span className="chip amber">Pilot</span></div>
        <h2 style={{ marginTop: 8 }}>Sign in</h2>
        <p className="mut small" style={{ margin: "6px 0 14px" }}>Use the email you were invited or approved with. New here? <a href="/signup" data-testid="to-signup">Request access</a>.</p>
        {sp.err && <p className="flash err" role="alert">{sp.err}</p>}
        {sp.sent && <p className="flash ok" role="status">Check {sp.email} for a sign-in link. Open it in this same browser.</p>}
        <form action={sendSignInLink} className="grid" style={{ gap: 12 }}>
          <label className="f">Email<input name="email" type="email" required defaultValue={sp.email ?? ""} autoComplete="email" /></label>
          <button className="btn pri">Email me a sign-in link</button>
        </form>
        <details className="pw">
          <summary>Sign in with a password</summary>
          <form action={signInWithPassword} className="grid" style={{ gap: 12 }}>
            <label className="f">Email<input name="email" type="email" required defaultValue={sp.email ?? ""} autoComplete="username" /></label>
            <label className="f">Password<input name="password" type="password" required autoComplete="current-password" /></label>
            <button className="btn">Sign in</button>
          </form>
        </details>
        <p className="note">All event data in this pilot is fictional.</p>
      </div>
    </div>
  );
}
