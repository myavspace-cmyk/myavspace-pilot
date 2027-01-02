import Link from "next/link";
import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import Markdown from "@/app/Markdown";
import { requireUser } from "@/lib/session";
import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { myAdmin } from "@/lib/admin";
import { BRIEF_PREFIX, TOPICS, fetchTopic } from "@/lib/us-regulatory";

type Brief = { id: string; title: string; body: string | null; link_url: string | null; link_label: string | null };

export default async function USRegulatory() {
  const s = await requireUser();
  if (!s.memberships.some(m => m.orgs.kind === "production" || m.orgs.kind === "labor")) notFound();
  const now = new Date();
  const [feeds, published, admin] = await Promise.all([
    Promise.all(TOPICS.map(t => fetchTopic(t.term, now))),
    s.supabase.rpc("content_live", { p_kinds: ["resource"] }),
    myAdmin(),
  ]);
  const briefs = ((published.data ?? []) as Brief[])
    .filter(b => typeof b.title === "string" && b.title.startsWith(BRIEF_PREFIX))
    .sort((a, b) => b.title.localeCompare(a.title));
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer}
      fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/us-regulatory" title="U.S. Regulatory">
      <div className="head"><div><h1>U.S. Regulatory</h1>
        <p className="sub">Regulatory and insurance developments for live-event AV production companies and labor providers.</p></div></div>
      <section className="box sec" aria-labelledby="brief-title">
        <h2 id="brief-title">Weekly briefings</h2>
        {published.error ? <p>Published briefings couldn’t load. Please refresh to try again.</p> :
          briefs.length ? briefs.map(b => <details key={b.id} className="acct"><summary className="acct-sum"><b>{b.title}</b></summary>
            <div className="acct-body"><Markdown text={b.body} />
              {b.link_url && /^https:\/\//i.test(b.link_url) && <a href={b.link_url} className="btn sm" rel="noreferrer" target="_blank">{b.link_label || "Source"}</a>}
            </div></details>) : <p className="mut">No editorial briefings have been published yet.</p>}
        {admin?.permissions.includes("content") && <p><Link className="btn sm" href="/admin/content/new?kind=resource">Create a briefing</Link></p>}
        {admin?.permissions.includes("content") && <p className="small mut">Publish a Resource with a title beginning “U.S. Regulatory | YYYY-MM-DD | ” to include it here.</p>}
      </section>
      <section className="box sec" aria-labelledby="watch-title">
        <h2 id="watch-title">Initial review items · January 1, 2027</h2>
        <h3>Federal worker classification</h3>
        <p>DOL announced a final rule scheduled to take effect January 22, 2027. It revises the federal wage-and-hour analysis. State tests and tax rules can differ.</p>
        <p><b>Review</b> Document how crew assignments are controlled and how technicians operate their businesses. Check state rules for each venue. <a href="https://www.federalregister.gov/d/2026-23777" target="_blank" rel="noreferrer">Federal Register rule</a></p>
        <h3>Payroll reporting</h3>
        <p>IRS guidance lists a $192,300 Social Security wage base for 2027 and a $2,100 inflation-adjusted reporting threshold for certain payments.</p>
        <p><b>Review</b> Confirm payroll settings and applicable 1099 exceptions with your tax adviser. <a href="https://www.irs.gov/publications/p15" target="_blank" rel="noreferrer">IRS Publication 15</a></p>
        <h3>Workers’ compensation coverage</h3>
        <p>Private-sector coverage requirements generally depend on the state. Confirm coverage for each event location and the work performed with your broker.</p>
        <p><a href="https://www.dol.gov/policy-regulations/pay-benefits/workplace-injury-compensation/workers-compensation" target="_blank" rel="noreferrer">DOL overview</a></p>
      </section>
      <section className="sec" aria-labelledby="feed-title">
        <h2 id="feed-title">Federal Register updates</h2>
        <p className="sub">Search results for the past seven days, checked on page load with up to an hour of caching. These results have not been editorially reviewed. Open each source to confirm scope and effective dates.</p>
        {TOPICS.map((t, i) => <section key={t.id} className="box sec">
          <h3>{t.label}</h3>
          <p><b>Business review</b> {t.review}</p>
          {feeds[i].unavailable ? <p className="mut">The source is temporarily unavailable. Try again later.</p> :
            !feeds[i].documents.length ? <p className="mut">No matching documents returned for this period.</p> :
            <ul>{feeds[i].documents.map(d => {
              return <li key={d.document_number}><a href={d.html_url} target="_blank" rel="noreferrer">{d.title}</a>
                <span className="small mut"> · {d.type} · {d.publication_date}</span></li>;
            })}</ul>}
        </section>)}
      </section>
      <section className="box sec"><h2>State and federal resources</h2>
        <p>State rules and insurance requirements vary. Check the agencies for each event location.</p>
        <ul>
          <li><a href="https://www.dol.gov/agencies/whd/flsa/misclassification" target="_blank" rel="noreferrer">U.S. DOL worker classification</a></li>
          <li><a href="https://www.irs.gov/publications/p15" target="_blank" rel="noreferrer">IRS employer tax guide</a></li>
          <li><a href="https://www.dol.gov/agencies/whd/state/contacts" target="_blank" rel="noreferrer">State labor offices</a></li>
          <li><a href="https://www.dol.gov/agencies/oasam/business-operations-center/osdbu/compliance-assistance/state" target="_blank" rel="noreferrer">State workers’ compensation resources</a></li>
          <li><a href="https://content.naic.org/state-insurance-departments" target="_blank" rel="noreferrer">State insurance regulators directory</a></li>
          <li><a href="https://www.osha.gov/" target="_blank" rel="noreferrer">OSHA workplace safety</a></li>
        </ul>
        <p className="small mut">General information. Consult qualified counsel and your insurance broker for advice on a specific situation.</p>
      </section>
    </Shell>
  );
}
