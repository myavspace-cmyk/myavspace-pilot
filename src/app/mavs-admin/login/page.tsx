import AdminCard from "../Card";
import { adminSignIn } from "../actions";
import SignedOutNotice from "@/app/SignedOutNotice";
import { logoutMessage } from "@/lib/auto-logout";

export const metadata = { title: "MAVS Admin sign-in · MyAVSpace" };

export default async function AdminLogin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <AdminCard title="Admin sign-in" icon="lock-keyhole" err={sp.err ?? (sp.expired ? "Your admin session reached its 8-hour limit. Sign in again." : undefined)} msg={sp.msg ?? logoutMessage(sp.reason)}
      sub={<>For MyAVSpace platform administrators. Members sign in <a href="/login">here</a>.</>}>
      <SignedOutNotice />
      <form action={adminSignIn} className="grid" style={{ gap: 12 }} data-testid="admin-login">
        <input type="hidden" name="next" value={sp.next ?? ""} />
        {sp.invite && <input type="hidden" name="invite" value={sp.invite} />}
        <label className="f">Email<input name="email" type="email" required defaultValue={sp.email ?? ""} autoComplete="username" /></label>
        <label className="f">Password<input name="password" type="password" required autoComplete="current-password" /></label>
        <button className="qz-btn pri adm-wide"><span>Sign in</span></button>
      </form>
      <p className="mut small" style={{ marginTop: 14 }}>Next you'll enter the code from your authenticator app. Forgot your password or lost your phone? Ask another Super Admin to reset it. Admin accounts can't be recovered by email alone.</p>
    </AdminCard>
  );
}
