// "Your numbers" for companies: the last 12 months of the same invoices as the Invoices page.
import Link from "next/link";
import Shell from "@/app/Shell";
import { requireUser } from "@/lib/session";
import { companyStaff } from "@/lib/company-scope";
import { denyInhouseTech } from "@/lib/office-guard";
import { todayIn } from "@/lib/invoice-glance";
import { companyInvoices } from "@/lib/invoice-hub-data";
import NumbersView from "@/app/invoices/hub/NumbersView";

export default async function Numbers() {
  const s = await requireUser();
  await denyInhouseTech(s);
  const inv = await companyInvoices(s);
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/billing" title="Your numbers">
      <div>
        <div className="head"><div><Link href="/billing" className="small mut">← Invoices</Link><h1 style={{ marginTop: 6 }}>Your numbers</h1><p className="sub">The last 12 months.</p></div></div>
        <NumbersView list={inv.list} problems={inv.problems} full={inv.full} dirs={[...(inv.hasIn ? ["in" as const] : []), ...(inv.hasOut ? ["out" as const] : [])]} today={todayIn()} exportHref="/billing/numbers/export" />
      </div>
    </Shell>
  );
}
