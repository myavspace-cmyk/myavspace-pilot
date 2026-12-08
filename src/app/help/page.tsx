import Shell from "@/app/Shell";
import { requireUser } from "@/lib/session";
import Markdown from "../Markdown";

// Help center: getting started, help articles, FAQ and resources written in MAVS Admin > Content Management.
type Item = { id: string; kind: string; title: string; body: string | null; link_url: string | null; link_label: string | null };
const GROUPS: [string, string][] = [["onboarding", "Getting started"], ["help", "Help articles"], ["faq", "Frequently asked questions"], ["resource", "Resources"]];

export default async function Help() {
  const s = await requireUser();
  const { data } = await s.supabase.rpc("content_live", { p_kinds: GROUPS.map(([k]) => k) });
  const items = (data ?? []) as Item[];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/help" title="Help">
      <div className="head"><div><h1>Help</h1><p className="sub">Guides, answers and resources. Terms, privacy and community guidelines are linked at the bottom.</p></div></div>
      {!items.length && <div className="empty">Help articles are on their way.</div>}
      {GROUPS.map(([k, label]) => { const list = items.filter((i) => i.kind === k); return list.length ? (
        <section key={k} className="box sec"><h2 style={{ marginTop: 0 }}>{label}</h2>
          {list.map((i) => <details key={i.id} className="acct" open={list.length === 1}><summary className="acct-sum"><b>{i.title}</b></summary>
            <div className="acct-body"><Markdown text={i.body} />{i.link_url && <a className="btn sm" href={i.link_url}>{i.link_label || "Open"}</a>}</div></details>)}
        </section>) : null; })}
      <p><a className="btn" href="/support/new">Contact support</a> <a className="btn" href="/support">My requests</a></p>
      <p className="small mut"><a href="/legal/terms">Terms of Service</a> · <a href="/legal/privacy">Privacy Policy</a> · <a href="/legal/guidelines">Community Guidelines</a></p>
    </Shell>
  );
}
