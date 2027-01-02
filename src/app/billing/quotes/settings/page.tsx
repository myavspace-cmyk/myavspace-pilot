// What appears on this company's client quotes and invoices. Payment instructions are visible only to company admins
// here, and to whoever is given the PDF.
import Link from "next/link";
import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { companyStaff } from "@/lib/company-scope";
import { requireUser } from "@/lib/session";
import { denyInhouseTech } from "@/lib/office-guard";
import { canUse, DEFAULT_FEE_LABEL, safeColor, type DocCompany } from "@/lib/client-doc";
import { saveDocSettings } from "../actions";
import "../quotes.css";

export default async function ClientDocSettings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  await denyInhouseTech(s);
  const orgs = s.memberships.filter((m) => m.role === "admin" && canUse(m.orgs?.kind));
  const org = orgs.find((m) => m.org_id === sp.org) ?? orgs[0];
  if (!org) notFound();
  const { data, error } = await s.supabase.rpc("client_doc_settings_get", { p_org: org.org_id });
  const c = (data ?? {}) as DocCompany;
  const area = (k: keyof DocCompany, label: string, ph: string) => <label className="f">{label}<textarea name={k} rows={5} maxLength={2000} defaultValue={String(c[k] ?? "")} placeholder={ph} data-testid={`set-${k}`} /></label>;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/billing" title="PDF settings">
      <div className="head"><div><Link href={`/billing/quotes?org=${org.org_id}`} className="small mut">← Client quotes &amp; invoices</Link><h1 style={{ marginTop: 6 }}>PDF settings</h1><p className="sub">For {org.orgs.name}. Finished documents keep the settings they had.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {error || !data ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load your settings. Refresh the page to try again.</div> : (
        <form action={saveDocSettings} className="box sec cq-form" data-testid="doc-settings-form"><input type="hidden" name="org" value={org.org_id} />
          <div className="cq-grid">
            <label className="f">Line under your company name<input name="tagline" maxLength={200} defaultValue={c.tagline} placeholder="e.g. AV Production & Technical Staffing" /></label>
            <label className="f">Contact line<input name="contact" maxLength={200} defaultValue={c.contact} placeholder="email | website" /></label>
            <label className="f">Color<input name="color" type="color" defaultValue={safeColor(c.color)} /></label>
            <label className="f">Fee name<input name="fee_label" maxLength={200} defaultValue={c.fee_label} placeholder={DEFAULT_FEE_LABEL} /></label>
            <label className="f">Usual fee %<input name="fee_pct" inputMode="decimal" defaultValue={c.fee_pct ?? ""} placeholder="0" /></label>
            <label className="f">Usual deposit %<input name="deposit_pct" inputMode="decimal" defaultValue={c.deposit_pct ?? ""} placeholder="0" /></label>
            <label className="f">Invoices due after (days)<input name="terms_days" inputMode="numeric" defaultValue={c.terms_days ?? 30} /></label>
          </div>
          {area("scope_notes", "Billing and scope notes", "What's included, overtime rules, cancellation terms")}
          {area("deposit_pay", "How to pay the deposit (on quotes)", "Who to pay and how")}
          {area("final_pay", "How to pay the invoice (on invoices)", "Who to pay and how")}
          <p className="small mut">Only your company&apos;s admins can see payment instructions here. They print on the PDF, so anyone you send it to can read them.</p>
          <label className="f">Footer<input name="footer" maxLength={200} defaultValue={c.footer} placeholder="e.g. Thank you for your business" /></label>
          <button className="btn pri" style={{ marginTop: 12 }} data-testid="set-save">Save settings</button>
        </form>)}
    </Shell>
  );
}
