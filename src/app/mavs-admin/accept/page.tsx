import AdminCard from "../Card";
import { claimInvite, registerForInvite } from "../actions";
import { createClient } from "@/lib/supabase/server";
import { ROLE_LABEL } from "@/lib/admin";

export const metadata = { title: "Administrator invite · MAVS Admin" };

export default async function Accept({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const token = sp.token ?? "";
  const sb = await createClient();
  const [{ data: info }, { data: { user } }] = await Promise.all([sb.rpc("admin_invite_info", { p_token: token }), sb.auth.getUser()]);
  const inv = ((info as { email: string | null; role: string; state: string; has_account: boolean }[] | null) ?? [])[0];
  if (!inv || inv.state !== "open") {
    return <AdminCard title="Invite not valid" icon="ban" err={sp.err}
      sub={inv ? `This invite was ${inv.state}. Ask a Super Admin for a new link.` : "This link isn't a valid administrator invite."}><a className="btn" href="/mavs-admin/login">Go to admin sign-in</a></AdminCard>;
  }
  const role = ROLE_LABEL[inv.role] ?? inv.role;
  if (sp.sent) {
    return <AdminCard title="Check your email" icon="circle-check" sub={`We sent a confirmation link to ${sp.sent}. Open it in this browser and you'll come back here to finish joining as ${role}.`}>{null}</AdminCard>;
  }
  return (
    <AdminCard title={`Join as ${role}`} icon="user-plus" err={sp.err}
      sub={inv.email ? <>This invite is for <b>{inv.email}</b>. Administrators sign in with a password and an authenticator app.</>
        : <>This is a one-time setup link for the platform owner. Use the email you'll sign in with. It must be confirmed.</>}>
      {user ? (
        <form action={claimInvite} className="grid" style={{ gap: 12 }}>
          <input type="hidden" name="token" value={token} />
          <p className="small" style={{ margin: 0 }}>Signed in as <b>{user.email}</b>.</p>
          <button className="qz-btn pri adm-wide"><span>Accept invite</span></button>
        </form>
      ) : (
        <>
          {!inv.has_account && (
            <form action={registerForInvite} className="grid" style={{ gap: 12 }} data-testid="invite-register">
              <input type="hidden" name="token" value={token} />
              <label className="f">Email<input name="email" type="email" required defaultValue={inv.email ?? ""} readOnly={!!inv.email} autoComplete="username" /></label>
              <label className="f">Password (12+ characters)<input name="password" type="password" minLength={12} required autoComplete="new-password" /></label>
              <label className="f">Password again<input name="confirm" type="password" minLength={12} required autoComplete="new-password" /></label>
              <button className="qz-btn pri adm-wide"><span>Create my admin sign-in</span></button>
            </form>
          )}
          <p className="small" style={{ marginTop: 14 }}><a href={`/mavs-admin/login?invite=${encodeURIComponent(token)}`}>I already have a MyAVSpace sign-in</a></p>
        </>
      )}
    </AdminCard>
  );
}
