import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { EMAIL_DELIVERY, EMAIL_STATUS, when, type EmailRow, type EmailType } from "@/lib/email";
import { retryEmail } from "../actions";

// Email delivery log: one row per email (recipient, type, time, status, reason). Failed emails can be retried once fixed;
// the retry keeps the same idempotency key, so nobody gets the same email twice.
export default async function EmailLog({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const status = sp.status && (EMAIL_STATUS[sp.status] || ["delivered", "delayed", "bounced", "complained"].includes(sp.status)) ? sp.status : "";
  const type = sp.type ?? "";
  const q = sp.q ?? "";
  const before = sp.before && /^\d+$/.test(sp.before) ? Number(sp.before) : null;
  const [{ data, error }, { data: ov }] = await Promise.all([
    s.supabase.rpc("admin_email_log", { p_status: status, p_type: type, p_q: q, p_before: before }),
    s.supabase.rpc("admin_email_overview"),
  ]);
  const rows = (data ?? []) as EmailRow[];
  const types = ((ov as { types?: EmailType[] } | null)?.types ?? []).filter((t) => t.managed_by === "app");
  const qs = (o: Record<string, string>) => `/admin/email/log?${new URLSearchParams({ ...(status ? { status } : {}), ...(type ? { type } : {}), ...(q ? { q } : {}), ...o })}`;
  const here = qs(before ? { before: String(before) } : {});
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/email" title="Email delivery log">
      <div className="head"><div><h1>Email delivery log</h1><p className="sub">Every email MyAVSpace queued, newest first. Sign-in emails sent by Supabase Auth appear in Supabase &gt; Logs instead.</p></div>
        <div className="row" style={{ gap: 8 }}><Link className="btn sm" href="/admin/email/suppressions">Do-not-email list</Link><Link className="btn sm" href="/admin/email">Email settings</Link></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {error ? <div className="empty">Your admin role doesn&apos;t include communications.</div> : <>
        <form className="row sec" style={{ gap: 8, flexWrap: "wrap" }} action="/admin/email/log">
          <select name="status" defaultValue={status} aria-label="Status"><option value="">All statuses</option>{Object.entries(EMAIL_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
            <optgroup label="Delivery report">{["delivered", "delayed", "bounced", "complained"].map((k) => <option key={k} value={k}>{EMAIL_DELIVERY[k][0]}</option>)}</optgroup></select>
          <select name="type" defaultValue={type} aria-label="Email type"><option value="">All emails</option>{types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select>
          <input name="q" defaultValue={q} placeholder="Recipient or subject" style={{ maxWidth: 240 }} />
          <button className="btn sm">Filter</button>
        </form>
        {!rows.length ? <div className="empty">No emails match.</div> : <div className="sc-scroll"><table className="sc-table" data-testid="email-log">
          <thead><tr><th>Queued</th><th>Recipient</th><th>Email</th><th>Status</th><th>Reason / error</th><th></th></tr></thead>
          <tbody>{rows.map((r) => {
            const [sl, sc] = EMAIL_STATUS[r.status] ?? [r.status, ""];
            return (
              <tr key={r.id}>
                <td className="small">{when(r.created_at)}{r.sent_at && <div className="mut">sent {when(r.sent_at)}</div>}</td>
                <td className="small">{r.name && <b>{r.name}<br /></b>}{r.to}</td>
                <td className="small">{r.type_label}{r.subject && <div className="mut">{r.subject}</div>}</td>
                <td><span className={`chip ${sc}`}>{sl}</span>{r.delivery && EMAIL_DELIVERY[r.delivery] && <div><span className={`chip ${EMAIL_DELIVERY[r.delivery][1]}`} title={r.delivery_at ? when(r.delivery_at) : ""} data-testid="email-delivery-chip">{EMAIL_DELIVERY[r.delivery][0]}</span></div>}
                  {r.attempts > 1 && <div className="small mut">{r.attempts} tries</div>}</td>
                <td className="small">{r.reason}{r.delivery_detail && <div className="mut">{r.delivery_detail}</div>}</td>
                <td>{r.status === "failed" && <form action={retryEmail}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={here} /><button className="btn sm">Retry</button></form>}</td>
              </tr>);
          })}</tbody></table></div>}
        {rows.length === 100 && <p><Link className="btn sm" href={qs({ before: String(rows[rows.length - 1].id) })}>Older</Link></p>}
      </>}
    </Shell>
  );
}
