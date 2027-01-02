import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";
import { EMAIL_CATEGORY, when, type EmailType } from "@/lib/email";
import { discardHeld, resumeHeld, saveEmailType, switchEmail, testEmailType } from "./actions";
import TemplateFields from "./TemplateFields";
import { SITE_URL } from "@/lib/env";

// Email: which emails MyAVSpace sends, their subject and text, on/off for optional ones, and the sending switch.
// Provider keys are never shown or stored here; they live in Supabase Edge Function secrets.
type O = { provider: string; worker_configured: boolean; counts: Record<string, number>; waiting: number; held_marketing?: number; mailing_address_set?: boolean; failed_24h: number; last_sent: string | null; types: EmailType[];
  suppressed?: number; last_event?: string | null; delivery_7d?: Record<string, number>; settings?: Record<string, string> };

export default async function EmailAdmin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data, error } = await s.supabase.rpc("admin_email_overview");
  const d = data as O | null;
  const designResult = await s.supabase.rpc("admin_email_design_get");
  const designs = ((designResult.data ?? {}) as { designs?: Record<string, unknown> }).designs ?? {};
  const on = d?.provider && d.provider !== "none";
  const app = (d?.types ?? []).filter((t) => t.managed_by === "app");
  const auth = (d?.types ?? []).filter((t) => t.managed_by !== "app");
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/email" title="Email">
      <div className="head"><div><h1>Email</h1><p className="sub">Emails members get about their work, reminders and announcements. Each one goes only to people who can already see that show or request in the app, and links back to it.</p></div>
        <Link className="btn sm pri" href="/admin/email/studio">Email Studio</Link>
        <Link className="btn sm" href="/admin/email/log" data-testid="email-log-link">Delivery log</Link></div>
      <Flash msg={sp.msg} err={sp.err} />
      {error || !d ? <div className="empty">Your admin role doesn&apos;t include communications.</div> : <>
        {(d.held_marketing ?? 0) > 0 && <section className="box sec" data-testid="email-held" style={{ borderColor: "var(--amber, #b45309)" }}>
          <p style={{ marginTop: 0 }}><LucideIcon name="triangle-alert" size={14} /> <b>{d.held_marketing} Marketing email{d.held_marketing === 1 ? " is" : "s are"} on hold</b> because
            the mailing address was missing when {d.held_marketing === 1 ? "it was" : "they were"} due. Marketing emails must show a postal address. Service, security and work emails are not affected.</p>
          {!d.mailing_address_set ? <p className="small">Add the mailing address in <Link href="/admin/settings">Admin → Settings</Link>, then come back here to send {d.held_marketing === 1 ? "it" : "them"}.</p> : <>
            <p className="small">The address is set. Held emails don&apos;t go out by themselves: resume to send them now (members who unsubscribed meanwhile are still left out), or choose not to send them.</p>
            <form className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "end" }}>
              <label className="f">Type {d.held_marketing} to confirm<input name="confirm" inputMode="numeric" required style={{ width: 90 }} data-testid="held-confirm" /></label>
              <button className="btn sm pri" formAction={resumeHeld} data-testid="held-resume">Resume and send</button>
              <button className="btn sm" formAction={discardHeld} data-testid="held-discard">Don&apos;t send them</button>
              <span className="small mut">Needs the Communications permission and a fresh sign-in.</span>
            </form></>}
        </section>}
        <section className="box sec" data-testid="email-status">
          <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <b>Sending</b><span className={`chip ${on ? "green" : "amber"}`}>{on ? `On (${d.provider})` : "Off: emails wait in the queue"}</span>
            <span className={`chip ${d.worker_configured ? "green" : "amber"}`}>{d.worker_configured ? "Worker connected" : "Worker not connected"}</span>
          </div>
          <p className="small" style={{ margin: "8px 0" }}>Last 7 days: {d.counts.sent ?? 0} sent · {d.counts.failed ?? 0} failed · {d.counts.skipped ?? 0} not sent (opted out, switched off or expired) · {d.waiting} waiting now.
            {d.last_sent ? ` Last sent ${when(d.last_sent)}.` : ""}</p>
          <p className="small" style={{ margin: "8px 0" }} data-testid="email-delivery">
            <b>Delivery (from Resend):</b>{" "}
            {d.last_event ? <>{d.delivery_7d?.delivered ?? 0} delivered · {d.delivery_7d?.bounced ?? 0} bounced · {d.delivery_7d?.complained ?? 0} marked as spam · {d.delivery_7d?.delayed ?? 0} delayed in the last 7 days. Last report {when(d.last_event)}.</>
              : <span className="mut">No reports yet. Connect the Resend webhook (docs/email-setup.md) to see delivered, bounced and spam reports.</span>}
            {" "}<Link href="/admin/email/suppressions" data-testid="email-suppressions-link">Do-not-email list ({d.suppressed ?? 0})</Link></p>
          {d.failed_24h > 0 && <p className="small"><LucideIcon name="triangle-alert" size={14} /> {d.failed_24h} failed in the last 24 hours. <Link href="/admin/email/log?status=failed">Review and retry</Link></p>}
          {!d.worker_configured && <p className="small mut">The send-email function and its Vault entries (email_worker_url, email_worker_secret) aren&apos;t set up yet. See docs/email-setup.md.</p>}
          <form action={switchEmail} className="row" style={{ gap: 8, marginTop: 8 }}>
            <input type="hidden" name="on" value={on ? "0" : "1"} />
            <button className={`btn sm ${on ? "" : "pri"}`} data-testid="email-switch">{on ? "Turn email off" : "Turn email on"}</button>
            <span className="small mut">Needs the Settings permission and a fresh sign-in. Waiting emails older than their limit (3 days for work emails, 20 hours for reminders) are dropped, not sent late.</span>
          </form>
        </section>

        <section className="box sec">
          <h2 style={{ marginTop: 0 }}>App emails</h2>
          <p className="small mut">Use {"{{title}}"} (the notification line, e.g. &quot;New booking offer: A1 · Fall Client Mixer&quot;), {"{{first_name}}"} and {"{{platform}}"}. Invitations also have {"{{inviter}}"} and {"{{org}}"}; the daily summary needs {"{{items}}"}. Each email shows a live preview as you type. Text supports **bold**, bullets and [links](/path). Don&apos;t add contact details, rates or file links: the button takes people to the signed-in app for those.</p>
          {app.map((t) => {
            const [cl, cc, essential] = EMAIL_CATEGORY[t.category] ?? [t.category, "", true];
            const fromMessage = t.key === "service_message" || t.key === "announcement";
            return (
              <details key={t.key} id={`t-${t.key}`} className="acct" data-testid="email-type">
                <summary className="acct-sum"><span className="acct-who"><b>{t.label}</b><span className="small mut" style={{ display: "block" }}>{t.recipients}</span></span>
                  <span className="acct-chips"><span className={`chip ${cc}`}>{cl}</span>{essential ? <span className="chip">Always on</span> : <span className={`chip ${t.enabled ? "green" : ""}`}>{t.enabled ? "On" : "Off"}</span>}
                    {t.digestible && <span className="chip" title="Members who chose the daily summary get this in it">Daily summary</span>}
                    <span className="chip">{t.sent_7d} sent / 7 days</span></span></summary>
                <div className="acct-body">
                  {t.description && <p className="small mut">{t.description}</p>}
                  <form action={saveEmailType} className="form">
                    <input type="hidden" name="key" value={t.key} />
                    {essential && <input type="hidden" name="essential" value="1" />}
                    {fromMessage ? <>
                      <input type="hidden" name="subject" value={t.subject} /><input type="hidden" name="body" value={t.body} /><input type="hidden" name="button_label" value={t.button_label} />
                    </> : <TemplateFields typeKey={t.key} category={t.category} subject={t.subject} body={t.body} button={t.button_label}
                      design={designs[t.key] ?? designs.global} settings={d.settings ?? {}} firstName={(s.profile?.full_name ?? "").split(" ")[0] || "Alex"} appUrl={SITE_URL} />}
                    {!essential && <label className="f row small" style={{ gap: 6 }}><input type="checkbox" name="enabled" value="1" defaultChecked={t.enabled} style={{ width: "auto" }} /> Send this email</label>}
                    <div className="row full" style={{ gap: 8 }}><button className="btn sm pri">Save</button>
                      {!fromMessage && <button className="btn sm" formAction={testEmailType}>Send me a sample</button>}
                      {t.updated_at && <span className="small mut">Updated {when(t.updated_at)}</span>}</div>
                  </form>
                </div>
              </details>);
          })}
        </section>

        <section className="box sec">
          <h2 style={{ marginTop: 0 }}>Sign-in and security emails</h2>
          <p className="small mut">Sent by Supabase Auth through the custom SMTP sender, so sign-in links work even when app email is off. Their branded templates are in the repo (supabase/templates) and are pasted into Supabase &gt; Authentication &gt; Emails. They can&apos;t be turned off.</p>
          <ul className="small">{auth.map((t) => <li key={t.key}><b>{t.label}</b>: {t.recipients}. <span className="mut">{t.description}</span></li>)}</ul>
        </section>
      </>}
    </Shell>
  );
}


