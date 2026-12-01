import Shell from "@/app/Shell";
import { requireUser } from "@/lib/session";

export default async function Billing() {
  const s = await requireUser();
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/billing" title="Billing">
      <div className="head"><div><h1>Billing</h1><p className="sub">Plans, payments and payouts</p></div></div>
      <div className="sim-note">Live billing is turned off for the pilot. No cards are charged, no payouts are sent, and no invoices leave the app.</div>
      <div className="box" style={{ marginTop: 16 }}><p className="mut">Quotes and pay rates are recorded so the booking workflow can be tested end to end.</p></div>
    </Shell>
  );
}
