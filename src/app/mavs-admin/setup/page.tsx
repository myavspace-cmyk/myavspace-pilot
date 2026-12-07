import { redirect } from "next/navigation";
import AdminCard from "../Card";
import { SetupAuthenticator } from "../CodeForms";
import { myAdmin, safeNext } from "@/lib/admin";

export const metadata = { title: "Set up two-step sign-in · MAVS Admin" };

export default async function Setup({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next, "/admin/security");
  const me = await myAdmin();
  if (!me) redirect("/");
  if (me.has_factor) redirect(`/mavs-admin/verify?next=${encodeURIComponent(next)}`);
  return (
    <AdminCard title="Set up two-step sign-in" icon="smartphone" err={sp.err}
      sub={me.mfa_required ? "Administrators must use an authenticator app. It takes about a minute." : "Protect your admin account with an authenticator app. It takes about a minute."}>
      <SetupAuthenticator next={next} />
      <p className="mut small" style={{ marginTop: 14 }}>Tip: add the same key to a second device (or your password manager) so losing one phone doesn't lock you out.</p>
    </AdminCard>
  );
}
