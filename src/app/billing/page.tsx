import Shell from "@/app/Shell";
import { requireUser } from "@/lib/session";

export default async function Billing() {
  const s = await requireUser();
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/billing">
      <h1>Billing</h1>
      <div className="card">
        <p><b>Live billing is turned off for the pilot.</b></p>
        <p className="muted">No cards are charged, no payouts are sent, and no invoices leave the app. Quotes and pay rates are recorded so the workflow can be tested.</p>
      </div>
    </Shell>
  );
}
