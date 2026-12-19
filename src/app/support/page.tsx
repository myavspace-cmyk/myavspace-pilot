import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { KIND, MEMBER_STATUS, when } from "@/lib/support";

type T = { id: string; number: number; kind: string; subject: string; status: string; target_label: string | null; updated_at: string; unread: boolean };
export default async function Support({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data, error } = await s.supabase.rpc("my_tickets");
  const list = (data ?? []) as T[];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/support" title="Support">
      <div className="head"><div><h1>Support</h1><p className="sub">Ask for help, report a problem, raise a dispute or appeal a decision. A person at MyAVSpace reads every request.</p></div>
        <Link className="btn pri" href="/support/new" data-testid="support-new">New request</Link></div>
      <Flash msg={sp.msg} err={sp.err} />
      <p className="small mut">Looking for how-tos? Try <Link href="/help">Help</Link> first.</p>
      <section className="box sec">{error ? <div className="empty" data-testid="load-error">Your requests couldn&apos;t load. Refresh to try again.</div> : !list.length ? <div className="empty">You haven&apos;t opened any requests.</div> : list.map((t) => {
        const [sl, sc] = MEMBER_STATUS[t.status];
        return <Link key={t.id} href={`/support/${t.id}`} className="acct-sum" style={{ display: "flex", textDecoration: "none", color: "inherit", borderBottom: "1px solid var(--line)" }} data-testid="my-ticket">
          <span className="acct-who">{t.unread ? <b>{t.subject}</b> : t.subject}<span className="small mut" style={{ display: "block" }}>#{t.number} · {KIND[t.kind]}{t.target_label ? ` · ${t.target_label}` : ""}</span></span>
          <span className="acct-chips">{t.unread && <span className="chip blue">New reply</span>}<span className={`chip ${sc}`}>{sl}</span></span>
          <span className="small mut acct-date">{when(t.updated_at)}</span></Link>;
      })}</section>
    </Shell>
  );
}
