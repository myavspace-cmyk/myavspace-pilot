import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { myAdmin, adminRedirectFor } from "@/lib/admin";
import { featureOn } from "@/lib/flags";
import { TEST_ABOUT, type TestKey } from "@/lib/test-accounts";
import { setupTestAccounts, switchToTestAccount } from "./actions";

// Super Admins and Support admins: switch into a sample account for each workstation to see the app as that user.
type Row = { key: TestKey; label: string; name: string; ready: boolean };

export default async function TestAccounts({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (!featureOn("test_accounts")) notFound();
  const sp = await searchParams;
  const s = await requireUser();
  const adm = await myAdmin();
  const { data, error } = await s.supabase.rpc("test_accounts_status");
  if (error) adminRedirectFor(error, "/admin/test-accounts");
  const rows = (data ?? []) as Row[];
  const isSuper = adm?.role === "super_admin";
  const missing = rows.filter((r) => !r.ready).length;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/test-accounts" title="Test accounts">
      <div className="head"><div><h1>Test accounts</h1>
        <p className="sub">See MyAVSpace exactly as each kind of user. These are sample accounts in sample companies: they never appear to real people, never get email, and no real account is entered.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {error ? <div className="empty">Test accounts are for Super Admins and admins with the Support permission.</div> : <>
        {missing > 0 && <section className="box sec"><h2>Set up</h2>
          <p>{missing} of {rows.length} test accounts aren&apos;t set up yet. Setting up creates them with their sample companies (Test Production Co, Test Labor Co, Test Event Planners).</p>
          {isSuper ? <form action={setupTestAccounts}><button className="btn pri" data-testid="ta-setup">Set up test accounts</button></form>
            : <p className="small mut">Only a Super Admin can set them up.</p>}</section>}
        <section className="box sec"><h2>Switch to a test account</h2>
          <p className="small mut">Switching signs you out of your admin account and into the sample one; a banner shows while you&apos;re in it. To come back, sign out from the banner and sign in as yourself. Each switch is recorded in the admin audit log and needs a recent sign-in.</p>
          <table className="stack"><tbody>{rows.map((r) => <tr key={r.key} data-testid="ta-row">
            <td data-l="Workstation"><b>{r.label}</b><div className="small mut">{r.name} · {TEST_ABOUT[r.key]}</div></td>
            <td>{r.ready ? <form action={switchToTestAccount}><input type="hidden" name="key" value={r.key} />
              <button className="btn sm" data-testid={`ta-switch-${r.key}`}>Switch to {r.label}</button></form> : <span className="small mut">Not set up</span>}</td>
          </tr>)}</tbody></table>
        </section>
        <p className="small mut">Please don&apos;t use real names, phone numbers or payment details in test accounts. What you create there stays inside the sample companies.</p>
      </>}
    </Shell>
  );
}
