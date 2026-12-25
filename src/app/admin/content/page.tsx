import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { day } from "@/lib/memberships";
import { KINDS, STATUS_CHIP } from "@/lib/content";

// Content Management: announcements, banners, welcome message, help, FAQ, public pages and legal pages, with drafts, scheduling and versions.
type Row = { id: string; kind: string; slug: string | null; title: string; status: string; version: number; published_version: number | null;
  publish_at: string | null; unpublish_at: string | null; updated_at: string; live: boolean; draft_ahead: boolean };

export default async function Content({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data, error } = await s.supabase.rpc("admin_content");
  const rows = (data ?? []) as Row[];
  const kind = sp.kind && KINDS[sp.kind] ? sp.kind : "";
  const list = kind ? rows.filter((r) => r.kind === kind) : rows;
  const review = rows.filter((r) => r.status === "in_review");
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/content" title="Content Management">
      <div className="head"><div><h1>Content Management</h1><p className="sub">Write announcements, the Home welcome message, help articles and legal pages. Every save keeps a version you can go back to.</p></div>
        <div className="row" style={{ gap: 8 }}><Link className="btn sm" href="/admin/content/landing" data-testid="content-landing">Landing page</Link><Link className="btn sm pri" href={`/admin/content/new${kind ? `?kind=${kind}` : ""}`} data-testid="content-new">New content</Link></div></div>
      <div className="row sec" style={{ gap: 8, flexWrap: "wrap" }}>
        <Link className="btn sm" href="/admin/content?kind=onboarding">Manage guides</Link>
        <Link className="btn sm" href="/admin/content?kind=faq">Manage FAQs</Link>
        <Link className="btn sm" href="/admin/content/new?kind=faq">Add FAQ</Link>
      </div>
      {(kind === "faq" || kind === "onboarding") && <p className="small mut">Open an item to edit, publish, unpublish or archive it. Choose its audience in the editor. No audience selected means all members.</p>}
      <Flash msg={sp.msg} err={sp.err} />
      {error ? <div className="empty">Your admin role doesn&apos;t include content.</div> : <>
        {review.length > 0 && <div className="flash err" style={{ display: "block" }}><b>Waiting for review:</b> {review.map((r, i) => <span key={r.id}>{i ? ", " : " "}<Link href={`/admin/content/${r.id}`}>{r.title}</Link></span>)}. A different administrator from the one who wrote it has to approve.</div>}
        <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
          <Link className={`chip ${!kind ? "blue" : ""}`} href="/admin/content">All ({rows.length})</Link>
          {Object.entries(KINDS).map(([k, [l]]) => { const n = rows.filter((r) => r.kind === k).length; return n || k === kind ? <Link key={k} className={`chip ${k === kind ? "blue" : ""}`} href={`/admin/content?kind=${k}`}>{l} ({n})</Link> : null; })}
        </div>
        <section className="box sec">
          {!list.length ? <div className="empty">Nothing here yet. Start with a welcome message or your Terms of Service.</div> : list.map((r) => {
            const [sl, sc] = STATUS_CHIP[r.status];
            const scheduled = r.publish_at && new Date(r.publish_at) > new Date();
            return (
              <Link key={r.id} href={`/admin/content/${r.id}`} className="acct-sum" style={{ display: "flex", textDecoration: "none", color: "inherit", borderBottom: "1px solid var(--line)" }} data-testid="content-row">
                <span className="acct-who"><b>{r.title}</b><span className="small mut" style={{ display: "block" }}>{KINDS[r.kind][0]}{r.slug ? ` · ${r.slug}` : ""} · v{r.version}</span></span>
                <span className="acct-chips"><span className={`chip ${sc}`}>{sl}</span>{r.live && <span className="chip green">Live v{r.published_version}</span>}
                  {scheduled && <span className="chip amber">Goes live {day(r.publish_at)}</span>}{r.draft_ahead && r.published_version ? <span className="chip">Unpublished changes</span> : null}</span>
                <span className="small mut acct-date">{day(r.updated_at)}</span>
              </Link>);
          })}
        </section>
      </>}
    </Shell>
  );
}
