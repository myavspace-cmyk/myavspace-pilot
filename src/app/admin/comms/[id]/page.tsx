import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import Markdown from "@/app/Markdown";
import { requireUser } from "@/lib/session";
import { CAT, day } from "@/lib/memberships";
import { CATEGORY, CHANNEL, STATUS, audienceText, type Audience, type Stats } from "@/lib/comms";
import { cancelMessage, copyMessage, reviewMessage, saveMessage, submitMessage, testMessage } from "../actions";
import MarketingDesignEditor, { type SavedColours } from "../MarketingDesignEditor";
import { decodeDesign, isDesignBody, previewUnsubscribe, renderMarketing } from "@/lib/marketing-design";
import { previewContext } from "@/lib/marketing-preview";

type Msg = { id: string; name: string; category: string; subject: string; body: string | null; link_url: string | null; link_label: string | null; channels: string[];
  audience: Audience; template_id: string | null; status: string; scheduled_at: string | null; confirmed_count: number | null; test_sent_at: string | null;
  created_by: string | null; updated_by: string | null; submitted_by: string | null; me: string; created_by_email: string | null; submitted_by_email: string | null;
  approved_by_email: string | null; review_note: string | null; sent_at: string | null; send_error: string | null; stats: Stats;
  recipients: { name: string; email: string; channel: string; status: string; read_at: string | null }[] };
type Tpl = { id: string; name: string; category: string; subject: string; body: string | null; link_url: string | null; link_label: string | null; channels: string[]; archived: boolean };
type Preview = { total: number; in_app: number; email: number; everyone: boolean; needs_approval: boolean; by_category: Record<string, number>; sample: string[]; unknown_emails: string[] };
type Plan = { code: string; name: string; status: string };
const local = (d: string | null) => (d ? new Date(new Date(d).getTime() - new Date(d).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
const DSTATUS: Record<string, string> = { delivered: "Delivered", held: "Held (email not connected)", skipped_optout: "Skipped: opted out", skipped_no_email: "Skipped: no email" };

export default async function CommEdit({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const sp = await searchParams;
  const s = await requireUser();
  const isNew = id === "new";
  const [{ data: list, error }, { data: planData }, got] = await Promise.all([s.supabase.rpc("admin_comms"), s.supabase.rpc("plan_catalog"),
    isNew ? Promise.resolve({ data: null }) : s.supabase.rpc("admin_comm_get", { p_id: id })]);
  const m = got.data as Msg | null;
  const tpls = (((list ?? {}) as { templates?: Tpl[] }).templates ?? []).filter((t) => !t.archived);
  const tpl = isNew && sp.template ? tpls.find((t) => t.id === sp.template) : undefined;
  const plans = ((planData ?? []) as Plan[]).filter((p) => p.status !== "draft");
  const src = m ?? (tpl ? { ...tpl, audience: {} as Audience, template_id: tpl.id, name: "", scheduled_at: null } : null);
  const aud: Audience = m?.audience ?? {};
  const designed = isDesignBody(src?.body ?? "");
  const fromTemplates: SavedColours[] = tpls.flatMap((x) => { const d = decodeDesign(x.body ?? "");
    return d ? [{ id: x.id, name: x.name, accent: d.accent, header: d.header, background: d.background, text: d.text }] : []; });
  const ctx = await previewContext(s.supabase);
  const draft = !m || m.status === "draft";
  const { data: pv } = m ? await s.supabase.rpc("admin_comm_preview", { p_audience: m.audience, p_category: m.category, p_channels: m.channels }) : { data: null };
  const p = pv as Preview | null;
  const tested = !!m?.test_sent_at;
  const canReview = m?.status === "pending_approval" && ![m.submitted_by, m.created_by, m.updated_by].includes(m.me);
  const [sl, sc] = STATUS[m?.status ?? "draft"];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/comms" title="Communications">
      <div className="head"><div><h1>{m?.subject ?? "New message"}</h1>
        {m && <p className="sub"><span className={`chip ${sc}`}>{sl}</span> · {CATEGORY[m.category][0]} · {audienceText(m.audience, CAT)}{m.created_by_email ? ` · by ${m.created_by_email}` : ""}</p>}</div>
        <Link className="btn sm" href="/admin/comms">All messages</Link></div>
      <Flash msg={sp.msg} err={sp.err} />
      {error || (!isNew && !m) ? <div className="empty">{error ? "Your admin role doesn't include communications." : "Not found."}</div> : <>
        {m?.send_error && <div className="flash err">The scheduled send failed and went back to draft: {m.send_error}</div>}
        {m?.status === "pending_approval" && <section className="box sec flash err" style={{ display: "block" }} data-testid="comm-review">
          <b>Waiting for a second admin</b>: {m.confirmed_count} recipients, sent for approval by {m.submitted_by_email}.
          {canReview ? <form action={reviewMessage} className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}><input type="hidden" name="id" value={m.id} />
            <input name="note" placeholder="Note (optional)" style={{ flex: "1 1 200px" }} />
            <button name="approve" value="1" className="btn sm pri" data-testid="comm-approve">Approve and send</button><button name="approve" value="0" className="btn sm">Send back</button></form>
            : <p className="small" style={{ margin: "6px 0 0" }}>A different MAVS Admin has to approve it. You can cancel it below.</p>}
        </section>}

        {draft ? <section className="box sec">
          {isNew && tpls.length > 0 && <p className="small">Start from a template: {tpls.map((t, i) => <span key={t.id}>{i ? " · " : ""}<Link href={`/admin/comms/new?template=${t.id}`}>{t.name}</Link></span>)}</p>}
          <form action={saveMessage} className="form">
            {m && <input type="hidden" name="id" value={m.id} />}
            {src?.template_id && <input type="hidden" name="template_id" value={src.template_id} />}
            {designed ? <input type="hidden" name="category" value="marketing" /> : <label className="f">Type<select name="category" defaultValue={src?.category ?? "marketing"}>{Object.entries(CATEGORY).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
              <span className="small mut">{CATEGORY.service[0]}: {CATEGORY.service[1]} {CATEGORY.marketing[0]}: {CATEGORY.marketing[1]}</span></label>}
            <label className="f">Internal name (optional)<input name="name" maxLength={80} defaultValue={m?.name ?? ""} /></label>
            {designed ? <MarketingDesignEditor body={src?.body} subject={src?.subject} link={src?.link_url} button={src?.link_label} ctx={ctx} fromTemplates={fromTemplates} /> : <><label className="f full">Subject (shows in the bell)<input name="subject" required maxLength={160} defaultValue={src?.subject ?? ""} data-testid="comm-subject" /></label>
            <label className="f full">Message<textarea name="body" rows={7} defaultValue={src?.body ?? ""} />
              <span className="small mut">{"{{first_name}}"} becomes each person&apos;s first name. Formatting: **bold**, *italic*, - bullets, [link](https://…).</span></label>
            <label className="f">Button link (optional, https://… or /page)<input name="link_url" defaultValue={src?.link_url ?? ""} /></label>
            <label className="f">Button text<input name="link_label" maxLength={40} defaultValue={src?.link_label ?? ""} /></label>
            </>}
            {designed ? <input type="hidden" name="channels" value="email" /> : <fieldset className="sc-perms full"><legend className="small">Channels</legend>
              {Object.entries(CHANNEL).map(([k, l]) => <label key={k} className="small"><input type="checkbox" name="channels" value={k} defaultChecked={(src?.channels ?? ["in_app"]).includes(k)} /> {l}</label>)}</fieldset>}
            <fieldset className="sc-perms full"><legend className="small">Audience: account types (none ticked = all)</legend>
              {Object.entries(CAT).map(([k, l]) => <label key={k} className="small"><input type="checkbox" name="cats" value={k} defaultChecked={aud.categories?.includes(k)} /> {l}</label>)}</fieldset>
            <fieldset className="sc-perms full"><legend className="small">Plans (none ticked = any)</legend>
              <label className="small"><input type="checkbox" name="plans" value="none" defaultChecked={aud.plans?.includes("none")} /> No plan</label>
              {plans.map((x) => <label key={x.code} className="small"><input type="checkbox" name="plans" value={x.code} defaultChecked={aud.plans?.includes(x.code)} /> {x.name}</label>)}</fieldset>
            <label className="f">Cities (one per line, blank = everywhere)<textarea name="markets" rows={2} defaultValue={(aud.markets ?? []).join("\n")} /></label>
            <label className="f">Or specific people (emails, one per line; overrides the filters)<textarea name="emails" rows={2} defaultValue={(aud.emails ?? []).join("\n")} /></label>
            <label className="f">Send at (blank = when you press Send)<input name="scheduled_at" type="datetime-local" defaultValue={local(src?.scheduled_at ?? null)} /></label>
            <div className="row full"><button className="btn sm pri" data-testid="comm-save">{m ? "Save changes" : "Save draft"}</button>
              <span className="small mut">Saving updates the recipient count. Any change means a new test send.</span></div>
          </form>
        </section> : null}

        {m && <>
          <section className="box sec"><h2 style={{ marginTop: 0 }}>Preview</h2>
            {decodeDesign(m.body ?? "") ? <iframe title="Saved marketing email preview" sandbox="" srcDoc={renderMarketing(decodeDesign(m.body ?? "")!, { appUrl: ctx.appUrl, name: ctx.name, subject: m.subject, button: m.link_label || "Open MyAVSpace", link: m.link_url || "/messages", first: (s.profile?.full_name || "there").split(" ")[0], unsubscribe: previewUnsubscribe(ctx.appUrl), address: ctx.address, support: ctx.support }).html} style={{ width: "100%", height: 580, border: "1px solid #ddd", background: "white" }} /> : <div className="content-preview"><p className="small mut" style={{ marginTop: 0 }}>{CATEGORY[m.category][0]} message</p><h3 style={{ marginTop: 0 }}>{m.subject}</h3>
              <Markdown text={(m.body ?? "").split("{{first_name}}").join((s.profile?.full_name ?? "there").split(" ")[0])} />
              {m.link_url && <span className="btn sm pri">{m.link_label || "Open"}</span>}</div>}
          </section>
          {draft && p && <section className="box sec" data-testid="comm-counts"><h2 style={{ marginTop: 0 }}>Recipients</h2>
            <p><b>{p.total}</b> member{p.total === 1 ? "" : "s"} match{p.total === 1 ? "es" : ""}{p.everyone ? " (every member)" : ""}.
              {m.channels.includes("in_app") && ` ${p.in_app} get it in the app${p.total - p.in_app ? ` (${p.total - p.in_app} turned off marketing)` : ""}.`}
              {m.channels.includes("email") && ` ${p.email} by email (held until email is connected)${p.total - p.email ? `; ${p.total - p.email} haven't opted in or have no email` : ""}.`}</p>
            <p className="small mut">{Object.entries(p.by_category).map(([k, n]) => `${CAT[k] ?? k}: ${n}`).join(" · ")}{p.sample.length ? ` · e.g. ${p.sample.join(", ")}` : ""}. Blocked, suspended and unapproved accounts are always left out.</p>
            {p.unknown_emails.length > 0 && <p className="flash err">No account for: {p.unknown_emails.join(", ")}</p>}
            {p.needs_approval && <p className="small"><b>Needs a second admin:</b> it goes to {p.everyone ? "every member" : `more than ${((list ?? {}) as { threshold?: number }).threshold ?? 25} people`}.</p>}
            <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
              <form action={testMessage}><input type="hidden" name="id" value={m.id} /><button className="btn sm" data-testid="comm-test">{tested ? "Send test again" : "Send test to me"}</button></form>
              {tested ? <form action={submitMessage} className="row" style={{ gap: 8, flexWrap: "wrap" }}><input type="hidden" name="id" value={m.id} />
                <label className="small">Type {p.total} to confirm<input name="confirm" inputMode="numeric" required style={{ width: 90 }} data-testid="comm-confirm" /></label>
                <button className="btn sm pri" data-testid="comm-send">{p.needs_approval ? "Send for approval" : m.scheduled_at && new Date(m.scheduled_at) > new Date() ? "Schedule" : "Send now"}</button></form>
                : <span className="small mut">Send yourself a test first. Then you can send it.</span>}
            </div>
            <p className="small mut" style={{ marginTop: 8 }}>Sending asks you to confirm it&apos;s you if you signed in more than 10 minutes ago.</p>
          </section>}
          <div className="row" style={{ gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
            {["draft", "pending_approval", "scheduled"].includes(m.status) && <form action={cancelMessage}><input type="hidden" name="id" value={m.id} /><button className="btn sm danger">Cancel message</button></form>}
            <form action={copyMessage}><input type="hidden" name="id" value={m.id} /><button className="btn sm">Make a copy</button></form>
          </div>
          {(m.status === "sent" || m.status === "sending") && <section className="box sec" data-testid="comm-report"><h2 style={{ marginTop: 0 }}>Delivery report</h2>
            <p>Sent {day(m.sent_at)}{m.approved_by_email ? `, approved by ${m.approved_by_email}` : ""}. <b>{m.stats.people}</b> people · <b>{m.stats.in_app}</b> delivered in the app · <b>{m.stats.read}</b> read
              {m.channels.includes("email") ? ` · ${m.stats.email_held} emails held` : ""} · {m.stats.skipped_optout} skipped (opted out){m.stats.skipped_no_email ? ` · ${m.stats.skipped_no_email} no email` : ""}.</p>
            <div style={{ overflowX: "auto" }}><table className="sc-table"><thead><tr><th>Name</th><th>Email</th><th>Channel</th><th>Result</th><th>Read</th></tr></thead><tbody>
              {m.recipients.map((r, i) => <tr key={i}><td>{r.name}</td><td>{r.email}</td><td>{r.channel === "in_app" ? "In-app" : "Email"}</td><td>{DSTATUS[r.status]}</td><td>{r.read_at ? day(r.read_at) : "—"}</td></tr>)}
            </tbody></table></div>
          </section>}
        </>}
      </>}
    </Shell>
  );
}
