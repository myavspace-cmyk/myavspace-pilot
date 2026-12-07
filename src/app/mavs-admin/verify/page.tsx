import { redirect } from "next/navigation";
import AdminCard from "../Card";
import { VerifyCode } from "../CodeForms";
import { confirmWithPassword } from "../actions";
import { myAdmin, safeNext } from "@/lib/admin";

export const metadata = { title: "Confirm it's you · MAVS Admin" };

// One page for three moments: the second step of sign-in, unlocking after 15 idle minutes, and confirming before a sensitive change.
export default async function Verify({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  const mode = sp.mode === "unlock" ? "unlock" : sp.mode === "reauth" ? "reauth" : "login";
  const me = await myAdmin();
  if (!me) redirect("/");
  const title = mode === "unlock" ? "Session locked" : mode === "reauth" ? "Confirm it's you" : "Two-step sign-in";
  const sub = mode === "unlock" ? "Your admin session locked after 15 minutes without activity."
    : mode === "reauth" ? "This change needs a fresh check (within the last 10 minutes)." : "Enter the code from your authenticator app.";
  if (me.has_factor) {
    return (
      <AdminCard title={title} sub={sub} icon={mode === "login" ? "smartphone" : "lock-keyhole"} err={sp.err}>
        <VerifyCode next={next} label={mode === "unlock" ? "Unlock" : mode === "reauth" ? "Confirm" : "Verify and continue"} />
        <form action="/auth/signout" method="post" style={{ marginTop: 12 }}><button className="btn sm">Sign out instead</button></form>
      </AdminCard>
    );
  }
  if (mode === "login") redirect(`/mavs-admin/setup?next=${encodeURIComponent(next)}`);
  return (
    <AdminCard title={title} sub={<>{sub} Enter your password. <b>Set up an authenticator</b> in the Security Center to use a code instead.</>} icon="lock-keyhole" err={sp.err}>
      <form action={confirmWithPassword} className="grid" style={{ gap: 12 }}>
        <input type="hidden" name="next" value={next} /><input type="hidden" name="mode" value={mode} />
        <label className="f">Password<input name="password" type="password" required autoComplete="current-password" /></label>
        <button className="qz-btn pri adm-wide"><span>{mode === "unlock" ? "Unlock" : "Confirm"}</span></button>
      </form>
      <form action="/auth/signout" method="post" style={{ marginTop: 12 }}><button className="btn sm">Sign out instead</button></form>
    </AdminCard>
  );
}
