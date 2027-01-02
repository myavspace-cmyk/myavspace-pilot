// "Your numbers" for freelancers: the last 12 months of the same invoices as the Invoices page.
import Link from "next/link";
import Shell from "@/app/Shell";
import { requireUser } from "@/lib/session";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { todayIn } from "@/lib/invoice-glance";
import { ownInvoices } from "@/lib/invoice-hub-data";
import NumbersView from "@/app/invoices/hub/NumbersView";
import "@/app/fx.css";

export default async function Numbers() {
  const s = await requireUser();
  const inv = await ownInvoices(s);
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/invoices" title="Your numbers">
      <div className={showFreelancerHome(s) ? "fx" : undefined}>
        <div className="head"><div><Link href="/invoices" className="small mut">← Invoices</Link><h1 style={{ marginTop: 6 }}>Your numbers</h1><p className="sub">The last 12 months.</p></div></div>
        <NumbersView list={inv.list} problems={inv.problems} full={inv.full} dirs={["in"]} today={todayIn()} exportHref="/invoices/numbers/export" />
      </div>
    </Shell>
  );
}
