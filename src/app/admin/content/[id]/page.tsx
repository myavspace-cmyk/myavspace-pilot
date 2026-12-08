import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import Markdown from "@/app/Markdown";
import { requireUser } from "@/lib/session";
import { CAT, day } from "@/lib/memberships";
import { KINDS, STATUS_CHIP, isLegal } from "@/lib/content";
import { contentStatus, publishContent, restoreContent, reviewContent, saveContent } from "../actions";

type Ver = { title: string; body: string | null; link_url: string | null; link_label: string | null; audience: string[] | null; version: number };
type Item = { id: string; kind: string; slug: string | null; title: string; status: string; sort: number; version: number; published_version: number | null;
  publish_at: string | null; unpublish_at: string | null; me: string; submitted_by: string | null; submitted_by_email: string | null; latest_by: string | null;
  latest: Ver | null; versions: { version: number; title: string; at: string; by: string | null; published_at: string | null; approved_by: string | null }[] };
const local = (d: string | null) => (d ? new Date(d).toISOString().slice(0, 16) : "");

export default async function ContentEdit({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const sp = await searchParams;
  const s = await requireUser();
  const isNew = id === "new";
  const { data, error } = isNew ? await s.supabase.rpc("admin_content") : await s.supabase.rpc("admin_content_get", { p_id: id });
  const it = isNew ? null : (data as Item | null);
  const kind = it?.kind ?? (sp.kind && KINDS[sp.kind] ? sp.kind : "announcement");
  const lv = it?.latest;
  const legal = isLegal(kind);
  const inReview = it?.status === "in_review";
  const canReview = inReview && it!.submitted_by !== it!.me && it!.latest_by !== it!.me;
  const [sl, sc] = STATUS_CHIP[it?.status ?? "draft"];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/content" title="Content Management">
      <div className="head"><div><h1>{it?.title ?? "New content"}</h1>
        <p className="sub">{KINDS[kind][0]}: {KINDS[kind][1]}{it ? <> · <span className={`chip ${sc}`}>{sl}</span> · draft v{it.version}{it.published_version ? `, live v${it.published_version}` : ""}</> : null}</p></div>
        <Link className="btn sm" href="/admin/content">All content</Link></div>
      <Flash msg={sp.msg} err={sp.err} />
      {error || (!isNew && !it) ? <div className="empty">{error ? "Your admin role doesn't include content." : "Not found."}</div> : <>
        {inReview && <section className="box sec flash err" style={{ display: "block" }} data-testid="review-card">
          <b>Waiting for review</b> (sent by {it!.submitted_by_email ?? "an admin"}). {canReview ? "Read the preview below, then approve or send it back." : "Another administrator has to approve it. You can withdraw it to keep editing."}
          {canReview ? <form action={reviewContent} className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            <input type="hidden" name="id" value={it!.id} /><input name="note" placeholder="Note (optional)" style={{ flex: "1 1 200px" }} />
            <button name="approve" value="1" className="btn sm pri" data-testid="review-approve">Approve and publish</button><button name="approve" value="0" className="btn sm">Send back</button></form>
            : <form action={contentStatus} style={{ marginTop: 10 }}><input type="hidden" name="id" value={it!.id} /><input type="hidden" name="status" value="withdraw" /><button className="btn sm">Withdraw from review</button></form>}
        </section>}
        <section className="box sec">
          <form action={saveContent} className="form">
            {it && <input type="hidden" name="id" value={it.id} />}
            <label className="f">Type<select name="kind" defaultValue={kind} disabled={!!it}>{Object.entries(KINDS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
            {it && <input type="hidden" name="kind" value={kind} />}
            <label className="f">Title<input name="title" required maxLength={160} defaultValue={lv?.title ?? it?.title ?? ""} /></label>
            {kind === "page" && <label className="f">Web address: /p/<input name="slug" required pattern="[a-z0-9\-]{2,60}" defaultValue={it?.slug ?? ""} placeholder="about" /></label>}
            {kind !== "page" && it?.slug && <input type="hidden" name="slug" value={it.slug} />}
            <label className="f full">Text<textarea name="body" rows={legal ? 18 : 8} defaultValue={lv?.body ?? ""} data-testid="content-body" />
              <span className="small mut">Formatting: # Heading, ## Smaller heading, **bold**, *italic*, - bullet, 1. numbered, [link text](https://…). A blank line starts a new paragraph.</span></label>
            <label className="f">Button link (optional, https://… or /page)<input name="link_url" maxLength={300} defaultValue={lv?.link_url ?? ""} /></label>
            <label className="f">Button text<input name="link_label" maxLength={40} defaultValue={lv?.link_label ?? ""} /></label>
            {!legal && kind !== "page" && kind !== "maintenance" && <fieldset className="sc-perms full"><legend className="small">Who sees it (none ticked = all members)</legend>
              {Object.entries(CAT).filter(([k]) => k !== "internal").map(([k, l]) => <label key={k} className="small"><input type="checkbox" name="aud" value={k} defaultChecked={(lv?.audience ?? []).includes(k)} /> {l}</label>)}</fieldset>}
            <label className="f">Publish at (blank = as soon as published)<input name="publish_at" type="datetime-local" defaultValue={local(it?.publish_at ?? null)} /></label>
            <label className="f">Take down at (optional)<input name="unpublish_at" type="datetime-local" defaultValue={local(it?.unpublish_at ?? null)} /></label>
            <label className="f">Order (lower shows first)<input name="sort" type="number" defaultValue={it?.sort ?? 0} /></label>
            <div className="row full"><button className="btn sm" disabled={inReview} data-testid="content-save">{it ? "Save as new draft" : "Save draft"}</button>
              {legal && <span className="small mut">Legal pages go to a second administrator for approval before they&apos;re public.</span>}</div>
          </form>
        </section>
        {it && lv && <>
          <section className="box sec"><h2 style={{ marginTop: 0 }}>Preview of draft v{lv.version}</h2>
            <div className="content-preview"><h3 style={{ marginTop: 0 }}>{lv.title}</h3><Markdown text={lv.body} />{lv.link_url && <span className="btn sm pri">{lv.link_label || "Learn more"}</span>}</div>
            <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              {!inReview && (it.published_version !== it.version || it.status !== "published") && <form action={publishContent}><input type="hidden" name="id" value={it.id} />
                <button className="btn sm pri" data-testid="content-publish">{legal ? "Send for review" : it.publish_at && new Date(it.publish_at) > new Date() ? "Schedule" : "Publish"}</button></form>}
              {it.published_version && !inReview && <form action={contentStatus}><input type="hidden" name="id" value={it.id} /><input type="hidden" name="status" value="unpublish" /><button className="btn sm">Unpublish</button></form>}
              {it.status !== "archived" && !inReview && <form action={contentStatus}><input type="hidden" name="id" value={it.id} /><input type="hidden" name="status" value="archived" /><button className="btn sm">Archive</button></form>}
              {it.published_version && kind === "page" && it.slug && <a className="btn sm" href={`/p/${it.slug}`} target="_blank">View live page</a>}
              {it.published_version && legal && <a className="btn sm" href={`/legal/${kind.slice(6)}`} target="_blank">View live page</a>}
            </div>
            <p className="small mut" style={{ marginTop: 8 }}>Publishing asks you to confirm it&apos;s you if you signed in more than 10 minutes ago.</p>
          </section>
          <section className="box sec"><h2 style={{ marginTop: 0 }}>Version history</h2>
            <table className="sc-table"><thead><tr><th>Version</th><th>Title</th><th>Saved</th><th>Live</th><th></th></tr></thead><tbody>
              {it.versions.map((x) => <tr key={x.version}><td>v{x.version}{x.version === it.published_version ? " (live)" : ""}</td><td>{x.title}</td><td>{day(x.at)}{x.by ? ` · ${x.by}` : ""}</td>
                <td>{x.published_at ? `${day(x.published_at)}${x.approved_by ? ` · approved by ${x.approved_by}` : ""}` : "—"}</td>
                <td>{x.version !== it.version && !inReview && <form action={restoreContent}><input type="hidden" name="id" value={it.id} /><input type="hidden" name="version" value={x.version} /><button className="btn sm">Restore</button></form>}</td></tr>)}
            </tbody></table>
          </section>
        </>}
      </>}
    </Shell>
  );
}
