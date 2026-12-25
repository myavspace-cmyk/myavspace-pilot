import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Shell from "@/app/Shell";
import { requireUser } from "@/lib/session";
import Markdown from "../Markdown";
import HelpOptions from "../HelpOptions";
import Link from "next/link";
import { myAdmin } from "@/lib/admin";

// Help center: getting started, help articles, FAQ and resources written in MAVS Admin > Content Management.
type Item = { id: string; kind: string; title: string; body: string | null; link_url: string | null; link_label: string | null };
const GROUPS: [string, string][] = [["onboarding", "Getting started"], ["help", "Help articles"], ["faq", "Frequently asked questions"], ["resource", "Resources"]];

export default async function Help() {
  const s = await requireUser();
  const [{ data, error }, admin] = await Promise.all([
    s.supabase.rpc("content_live", { p_kinds: GROUPS.map(([k]) => k) }),
    myAdmin(),
  ]);
  const items = (data ?? []) as Item[];
  const { data: offData, error: offError } = await s.supabase.rpc("my_features_off");
  const suggestionsOn = !offError && !((offData as string[] | null) ?? []).includes("suggestions");
  const { data: pubData } = await s.supabase.rpc("platform_public");
  const pub = (pubData ?? {}) as { support_email?: string | null; support_phone?: string | null };
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/help" title="Help & support">
      <div className="head"><div><h1>Help &amp; support</h1><p className="sub">Choose the kind of help you need.</p></div></div>
      <HelpOptions suggestionsOn={suggestionsOn} />
      <section id="help-guides" className="sec" aria-labelledby="help-guides-title">
      <h2 id="help-guides-title">Help guides</h2>
      {admin?.permissions.includes("content") && <div className="row sec" style={{ gap: 8, flexWrap: "wrap" }}>
        <Link className="btn sm" href="/admin/content?kind=onboarding">Manage guides</Link>
        <Link className="btn sm" href="/admin/content?kind=faq">Manage FAQs</Link>
      </div>}
      {error ? <div className="flash err" data-testid="load-error">Help articles couldn&apos;t load. Refresh to try again, or contact support below.</div> : !items.length && <div className="empty">Help articles are on their way.</div>}
      {GROUPS.map(([k, label]) => { const list = items.filter((i) => i.kind === k); return list.length ? (
        <section key={k} className="box sec"><h2 style={{ marginTop: 0 }}>{label}</h2>
          {list.map((i) => <details key={i.id} className="acct" open={list.length === 1}><summary className="acct-sum"><b>{i.title}</b></summary>
            <div className="acct-body"><Markdown text={i.body} />{i.link_url && <a className="btn sm" href={i.link_url}>{i.link_label || "Open"}</a>}</div></details>)}
        </section>) : null; })}
      </section>
      <p><a className="btn" href="/support/new">Contact support</a> <a className="btn" href="/support">My requests</a></p>
      {(pub.support_email || pub.support_phone) && <p className="small">You can also reach us at {[pub.support_email && <a key="e" href={`mailto:${pub.support_email}`}>{pub.support_email}</a>, pub.support_phone].filter(Boolean).map((x, i) => <span key={i}>{i ? " or " : ""}{x}</span>)}.</p>}
      <p className="small mut"><a href="/legal/terms">Terms of Service</a> · <a href="/legal/privacy">Privacy Policy</a> · <a href="/legal/guidelines">Community Guidelines</a></p>
    </Shell>
  );
}
