import { redirect } from "next/navigation";
import AuthShell, { loginLook } from "../login/AuthShell";
import { setNewPassword } from "../login/actions";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Choose a new password · MyAVSpace" };
export const dynamic = "force-dynamic";

// Reached from the reset email (the link signs you in first). Signed-in members can also use it to set a password.
export default async function ResetPassword({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect(`/forgot-password?err=${encodeURIComponent("That reset link expired. Request a new one.")}`);
  const look = await loginLook();
  return (
    <AuthShell look={look} heading={sp.verify ? "Choose your password" : "Choose a new password"}
      subtitle={sp.verify ? `To finish verifying ${user.email}` : `For ${user.email}`}>
      {sp.err && <p className="lg-msg lg-err" role="alert">{sp.err}</p>}
      {sp.verify && <p className="lg-msg">Use the password you signed up with, or choose a new one.</p>}
      <form action={setNewPassword} className="lg-form">
        <label className="lg-label" htmlFor="np1">{sp.verify ? "Password" : "New password"}</label>
        <input id="np1" className="lg-input" name="password" type="password" required minLength={8} autoComplete="new-password" />
        <label className="lg-label" htmlFor="np2">Type it again</label>
        <input id="np2" className="lg-input" name="password2" type="password" required minLength={8} autoComplete="new-password" />
        <button className="lg-btn lg-pri">SAVE PASSWORD</button>
      </form>
    </AuthShell>
  );
}
