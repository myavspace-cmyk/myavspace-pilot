import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";
import { day } from "@/lib/memberships";
import { CATEGORY, CHANNEL, STATUS, type Stats } from "@/lib/comms";
import { duplicateTemplate, saveTemplate } from "./actions";
import { isDesignBody } from "@/lib/marketing-design";

// Communications: messages to members (in-app now, email once Resend is connected), templates, consent.
type Msg = { id: string; name: string; subject: string; category: string; channels: string[]; status: string; scheduled_at: string | null; sent_at: string | null;
  updated_at: string; confirmed_count: number | null; by: string | null; stats: Stats | null };
type Tpl = { id: string; name: string; category: string; subject: string; body: string | null; link_url: string | null; link_label: string | null; channels: string[]; archived: boolean };

function TplFields({ t }: { t?: Tpl }) {
  return <>
    {t && <input type="hidden" name="id" value={t.id} />}
    <label className="f">Template name<input name="name" required maxLength={80} defaultValue={t?.name} /></label>
    <label className="f">Type<select name="category" defaultValue={t?.category ?? "marketing"}>{Object.entries(CATEGORY).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
    <label className="f full">Subject<input name="subject" required maxLength={160} defaultValue={t?.subject} /></label>
    <label className="f full">Text<textarea name="body" rows={5} defaultValue={t?.body ?? ""} /></label>
    <label className="f">Button link (optional)<input name="link_url" defaultValue={t?.link_url ?? ""} /></label>
    <label className="f">Button text<input name="link_label" maxLength={40} defaultValue={t?.link_label ?? ""} /></label>
    <fieldset className="sc-perms full"><legend className="small">Channels</legend>
      {Object.entries(CHANNEL).map(([k, l]) => <label key={k} className="small"><input type="checkbox" name="channels" value={k} defaultChecked={(t?.channels ?? ["in_app"]).includes(k)} /> {l}</label>)}</fieldset>
    {t && <label className="f row small" style={{ gap: 6 }}><input type="checkbox" name="archived" value="1" defaultChecked={t.archived} style={{ width: "auto" }} /> Archived</label>}
  </>;
}

export default async function Comms({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data, error } = await s.supabase.rpc("admin_comms");
  const d = (data ?? {}) as { messages: Msg[]; templates: Tpl[]; threshold: number; email_provider: string; opted_out: { in_app: number; email_in: number } };
  const waiting = (d.messages ?? []).filter((m) => m.status === "pending_approval");
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/comms" title="Communications">
      <div className="head"><div><h1>Communications</h1><p className="sub">Message members in the app (bell and Messages page). Every send needs a test to yourself first and the recipient count typed in.</p></div>
        <Link className="btn sm pri" href="/admin/comms/new" data-testid="comm-new">New message</Link></div>
      <Flash msg={sp.msg} err={sp.err} />
      {error ? <div className="empty">Your admin role doesn&apos;t include communications.</div> : <>
        {d.email_provider === "none" && <p className="small mut"><LucideIcon name="triangle-alert" size={14} /> Email isn&apos;t connected yet (Resend). Email sends are recorded as &quot;held&quot; and nothing leaves MyAVSpace until it is.</p>}
        {waiting.length > 0 && <div className="flash err" style={{ display: "block" }}><b>Waiting for a second admin:</b> {waiting.map((m, i) => <span key={m.id}>{i ? ", " : " "}<Link href={`/admin/comms/${m.id}`}>{m.subject}</Link></span>)}</div>}
        <p className="small mut">Sends to more than {d.threshold} people, or to every member, need a different MAVS Admin to approve. Consent: {d.opted_out?.in_app ?? 0} member{d.opted_out?.in_app === 1 ? " has" : "s have"} turned off marketing in the app; {d.opted_out?.email_in ?? 0} opted in to marketing email.</p>
        <section className="box sec">
          {!d.messages?.length ? <div className="empty">No messages yet.</div> : d.messages.map((m) => {
            const [sl, sc] = STATUS[m.status];
            return (
              <Link key={m.id} href={`/admin/comms/${m.id}`} className="acct-sum" style={{ display: "flex", textDecoration: "none", color: "inherit", borderBottom: "1px solid var(--line)" }} data-testid="comm-row">
                <span className="acct-who"><b>{m.subject}</b><span className="small mut" style={{ display: "block" }}>{CATEGORY[m.category][0]} · {m.channels.map((c) => c === "in_app" ? "In-app" : "Email").join(" + ")}{m.by ? ` · ${m.by}` : ""}</span></span>
                <span className="acct-chips"><span className={`chip ${sc}`}>{sl}</span>
                  {m.status === "scheduled" && m.scheduled_at && <span className="chip">{new Date(m.scheduled_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>}
                  {m.stats && <span className="chip">{m.stats.people} people · {m.stats.read} read</span>}</span>
                <span className="small mut acct-date">{day(m.sent_at ?? m.updated_at)}</span>
              </Link>);
          })}
        </section>
        <section className="box sec"><h2 style={{ marginTop: 0 }}>Templates</h2>
          <Link className="btn sm pri" href="/admin/comms/design">Marketing template designer</Link>
          <p className="small mut">Start a message from a template on the New message screen. Use {"{{first_name}}"} to greet people by name.</p>
          {(d.templates ?? []).map((t) => <details key={t.id} className="acct"><summary className="acct-sum"><span className="acct-who"><b>{t.name}</b><span className="small mut" style={{ display: "block" }}>{t.subject}</span></span>
            <span className="acct-chips"><span className="chip">{CATEGORY[t.category][0]}</span>{t.archived && <span className="chip">Archived</span>}</span></summary>
            <div className="acct-body">{isDesignBody(t.body ?? "") ? <div className="row" style={{ gap: 8 }}>
              <Link className="btn sm" href={`/admin/comms/design?template=${t.id}`}>Edit design</Link>
              <Link className="btn sm" href={`/admin/comms/new?template=${t.id}`}>Use it</Link>
              <form action={duplicateTemplate}><input type="hidden" name="id" value={t.id} /><button className="btn sm" data-testid="tpl-duplicate">Duplicate</button></form>
            </div> : <form action={saveTemplate} className="form"><TplFields t={t} /><div className="row full"><button className="btn sm pri">Save template</button>
              <Link className="btn sm" href={`/admin/comms/new?template=${t.id}`}>Use it</Link>
              <button className="btn sm" formAction={duplicateTemplate} formNoValidate data-testid="tpl-duplicate">Duplicate</button></div></form>}</div></details>)}
          <details className="acct"><summary className="acct-sum"><b><LucideIcon name="package" size={16} /> New template</b></summary>
            <div className="acct-body"><form action={saveTemplate} className="form"><TplFields /><div className="row full"><button className="btn sm pri">Create template</button></div></form></div></details>
        </section>
      </>}
    </Shell>
  );
}
