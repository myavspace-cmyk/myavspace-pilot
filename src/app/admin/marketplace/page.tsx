import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { day } from "@/lib/memberships";
import { moderate } from "../support/actions";

// Marketplace moderation: every gig, job, class, bulletin post and Find AV Services listing in one list, most-reported first.
type L = { type: string; id: string; title: string; owner: string | null; status: string; created_at: string; hidden_at: string | null; hidden_reason: string | null; reports: number };
const TYPES: Record<string, string> = { gig: "Gigs", job: "Jobs", class: "Classes", post: "Bulletin posts", org: "Find AV listings" };
const ONE: Record<string, string> = { gig: "Gig", job: "Job", class: "Class", post: "Bulletin post", org: "Find AV listing" };

export default async function Marketplace({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data, error } = await s.supabase.rpc("admin_listings");
  const all = (data ?? []) as L[];
  const type = sp.type && TYPES[sp.type] ? sp.type : "";
  const show = sp.show === "hidden" || sp.show === "reported" ? sp.show : "";
  const q = (sp.q ?? "").toLowerCase().trim();
  const list = all.filter((l) => (!type || l.type === type) && (show !== "hidden" || l.hidden_at) && (show !== "reported" || l.reports > 0)
    && (!q || `${l.title} ${l.owner ?? ""}`.toLowerCase().includes(q))).slice(0, 300);
  const link = (o: Record<string, string>) => `/admin/marketplace?${new URLSearchParams(Object.entries({ type, show, q: sp.q ?? "", ...o }).filter(([, x]) => x) as [string, string][])}`;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/marketplace" title="Marketplace">
      <div className="head"><div><h1>Marketplace</h1><p className="sub">Gigs, jobs, classes, bulletin posts and Find AV Services listings. Hiding one removes it for everyone except the company that posted it; they&apos;re told why and can appeal.</p></div>
        <Link className="btn sm" href="/admin/support?kind=report">Open reports</Link></div>
      <Flash msg={sp.msg} err={sp.err} />
      {error ? <div className="empty">Your admin role doesn&apos;t include moderation.</div> : <>
        <form className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
          {type && <input type="hidden" name="type" value={type} />}{show && <input type="hidden" name="show" value={show} />}
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Search title or company" style={{ flex: "1 1 220px" }} /><button className="btn sm">Search</button></form>
        <div className="row small" style={{ gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
          <Link className={`chip ${!type ? "blue" : ""}`} href={link({ type: "" })}>All ({all.length})</Link>
          {Object.entries(TYPES).map(([k, l]) => <Link key={k} className={`chip ${type === k ? "blue" : ""}`} href={link({ type: k })}>{l} ({all.filter((x) => x.type === k).length})</Link>)}
          <span className="mut" style={{ marginLeft: 8 }}>Show:</span>
          <Link className={`chip ${!show ? "blue" : ""}`} href={link({ show: "" })}>Everything</Link>
          <Link className={`chip ${show === "reported" ? "blue" : ""}`} href={link({ show: "reported" })}>Reported ({all.filter((x) => x.reports > 0).length})</Link>
          <Link className={`chip ${show === "hidden" ? "blue" : ""}`} href={link({ show: "hidden" })}>Hidden ({all.filter((x) => x.hidden_at).length})</Link></div>
        <section className="box sec">{!list.length ? <div className="empty">Nothing matches.</div> : list.map((l) => (
          <details key={`${l.type}-${l.id}`} className="acct" data-testid="listing-row">
            <summary className="acct-sum"><span className="acct-who"><b>{l.title}</b><span className="small mut" style={{ display: "block" }}>{ONE[l.type]} · {l.owner ?? "—"} · {l.status}</span></span>
              <span className="acct-chips">{l.reports > 0 && <span className="chip red">{l.reports} open report{l.reports === 1 ? "" : "s"}</span>}{l.hidden_at && <span className="chip amber">Hidden</span>}</span>
              <span className="small mut acct-date">{day(l.created_at)}</span></summary>
            <div className="acct-body">
              {l.hidden_at && <p className="small">Hidden {day(l.hidden_at)}: {l.hidden_reason}</p>}
              {l.reports > 0 && <p className="small"><Link href="/admin/support?view=all&kind=report">See reports</Link></p>}
              <form action={moderate} className="row" style={{ gap: 8, flexWrap: "wrap" }}><input type="hidden" name="type" value={l.type} /><input type="hidden" name="target" value={l.id} />
                <input type="hidden" name="hide" value={l.hidden_at ? "0" : "1"} /><input type="hidden" name="back" value={link({})} />
                <input name="reason" required minLength={5} maxLength={300} placeholder={l.hidden_at ? "Why it's OK again" : "Reason (the owner sees this)"} style={{ flex: "1 1 240px" }} />
                <button className={`btn sm ${l.hidden_at ? "" : "danger"}`}>{l.hidden_at ? "Restore" : "Hide"}</button></form>
            </div>
          </details>))}</section>
      </>}
    </Shell>
  );
}
