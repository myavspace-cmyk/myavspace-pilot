import Link from "next/link";
import Shell from "@/app/Shell";
import LucideIcon from "@/app/LucideIcon";
import { requireUser } from "@/lib/session";
import { SUPABASE_URL } from "@/lib/env";

// Integrations: what MyAVSpace is connected to, what each one powers, and what's waiting. Status only; there are no switches here,
// because connecting a provider needs its keys in Vercel and a code step. Key values are never shown, only whether one is set.
type I = { payment_provider: string; email_provider: string; sms_provider: string; billing_held: number; email_held: number; phones_on_file: number; ad_invoices_open: number;
  cron: { last_run: string | null; last_status: string | null; failed_24h: number; error?: string } | null };
const has = (k: string) => !!process.env[k];

function Card({ name, icon, ok, status, powers, waiting, steps }: { name: string; icon: string; ok: boolean | null; status: string; powers: string; waiting?: string; steps?: string[] }) {
  return (
    <section className="box sec" data-testid="integration">
      <div className="row" style={{ gap: 10, alignItems: "flex-start" }}><span className="qz-ico sc-ico"><LucideIcon name={icon} size={18} /></span>
        <div style={{ flex: 1 }}><div className="row" style={{ gap: 8, flexWrap: "wrap" }}><b>{name}</b><span className={`chip ${ok === null ? "" : ok ? "green" : "amber"}`}>{status}</span></div>
          <p className="small" style={{ margin: "4px 0" }}>{powers}</p>
          {waiting && <p className="small mut" style={{ margin: "4px 0" }}>{waiting}</p>}
          {steps && <details><summary className="small">How to connect</summary><ol className="small" style={{ paddingLeft: 18 }}>{steps.map((x, i) => <li key={i}>{x}</li>)}</ol></details>}</div></div>
    </section>);
}

export default async function Integrations() {
  const s = await requireUser();
  const { data, error } = await s.supabase.rpc("admin_integrations");
  const d = data as I | null;
  const host = (() => { try { return new URL(SUPABASE_URL).host; } catch { return "not set"; } })();
  const env = process.env.VERCEL_ENV ?? "local";
  const sha = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7);
  const cronOk = d?.cron && !d.cron.error ? d.cron.last_status === "succeeded" && d.cron.failed_24h === 0 : null;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/integrations" title="Integrations">
      <div className="head"><div><h1>Integrations</h1><p className="sub">The services MyAVSpace runs on and connects to. Nothing here can be switched on by accident: each provider needs its keys added in Vercel and a short code step.</p></div>
        <Link className="btn sm" href="/admin/settings">Platform Settings</Link></div>
      {error || !d ? <div className="empty">Your admin role doesn&apos;t include settings, billing or communications.</div> : <>
        <h2>Running</h2>
        <Card name="Supabase" icon="shield-check" ok status="Connected" powers={`Database, sign-in and file storage (${host}). Security rules are enforced here for every page and action.`} />
        <Card name="Vercel" icon="external-link" ok status={env === "production" ? "Production" : env} powers={`Hosts the app and builds each change from GitHub${sha ? ` (this version: ${sha})` : ""}.`} />
        <Card name="Scheduled jobs" icon="clock" ok={cronOk} status={d.cron?.error ? "Can't read status" : d.cron?.last_run ? (cronOk ? "Running" : "Check") : "No runs in 7 days"}
          powers="Every 15 minutes: scheduled bulk changes, price changes and scheduled messages."
          waiting={d.cron?.last_run ? `Last run ${new Date(d.cron.last_run).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET: ${d.cron.last_status}. ${d.cron.failed_24h} failed in the last 24 hours.` : undefined} />
        <h2>Waiting to be connected</h2>
        <Card name="Stripe (payments)" icon="award" ok={d.payment_provider !== "none"} status={d.payment_provider !== "none" ? d.payment_provider : has("STRIPE_SECRET_KEY") ? "Key added, not switched on" : "Not connected"}
          powers="Membership charges, usage and booking fees, ad invoices, receipts and refunds. Until then everything money-related is recorded only and nothing is charged."
          waiting={`${d.billing_held} membership update${d.billing_held === 1 ? "" : "s"} held for Stripe · ${d.ad_invoices_open} ad invoice${d.ad_invoices_open === 1 ? "" : "s"} open (recorded only).`}
          steps={["Create the MyAVSpace Stripe account (test mode first).", "Add STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET in Vercel > Settings > Environment Variables.", "Ask Claude to connect billing: it maps plans to Stripe prices, sends the held queue once each, and tests in test mode before you approve going live."]} />
        <Card name="Resend (email)" icon="video" ok={d.email_provider !== "none"} status={d.email_provider !== "none" ? `On (${d.email_provider})` : "Off"}
          powers="Work emails (offers, staffing, schedule changes, cancellations, invoices), reminders, Communications emails, and sign-in links through Supabase Auth's custom SMTP sender. The Resend key is kept in Supabase Edge Function secrets, never in Vercel or the browser."
          waiting={`${d.email_held} Communications email${d.email_held === 1 ? "" : "s"} waiting. Templates, the on/off switch and the delivery log are on the Email page.`}
          steps={["Create a Resend account and verify your sending domain (SPF, DKIM and DMARC records in your DNS).", "Add RESEND_API_KEY, EMAIL_FROM, EMAIL_WORKER_SECRET and APP_URL as Supabase Edge Function secrets, and the worker URL and secret in Supabase Vault (docs/email-setup.md).", "Set Resend as the custom SMTP server in Supabase > Authentication > Emails and paste the templates from supabase/templates.", "Send yourself samples from MAVS Admin > Email, then turn email on there."]} />
        <Card name="Twilio (text messages)" icon="smartphone" ok={d.sms_provider !== "none"} status={d.sms_provider !== "none" ? d.sms_provider : has("TWILIO_ACCOUNT_SID") ? "Key added, not switched on" : "Not connected"}
          powers="Optional texts for call changes and urgent notices. Texts need each member's opt-in first; nothing sends texts today."
          waiting={`${d.phones_on_file} member${d.phones_on_file === 1 ? " has" : "s have"} a phone number on file.`}
          steps={["Create a Twilio account and register a sending number (US texting needs 10DLC registration).", "Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and the number in Vercel.", "Ask Claude to add text opt-in and call-change texts."]} />
      </>}
    </Shell>
  );
}
