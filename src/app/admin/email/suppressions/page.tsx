import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { SUPPRESSION_REASON, when } from "@/lib/email";
import { suppressEmail, unsuppressEmail } from "../actions";

// Do-not-email list: addresses MyAVSpace won't email (hard bounces and spam complaints reported by Resend, addresses
// Resend blocks, and ones an admin added). Every email type checks it, sign-in emails from Supabase Auth excepted.
type Row = { email: string; reason: string; detail: string | null; created_at: string; removed_at: string | null; removed_note: string | null; name: string | null };

export default async function Suppressions({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const all = sp.all === "1";
  const { data, error } = await s.supabase.rpc("admin_email_suppressions", { p_include_removed: all });
  const rows = (data ?? []) as Row[];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/email" title="Do-not-email list">
      <div className="head"><div><h1>Do-not-email list</h1><p className="sub">Addresses MyAVSpace won&apos;t email: hard bounces and spam complaints reported by Resend, addresses Resend blocks, and ones added here. Sending to bad addresses hurts delivery for everyone, so they&apos;re skipped automatically.</p></div>
        <div className="row" style={{ gap: 8 }}><Link className="btn sm" href="/admin/email/log">Delivery log</Link><Link className="btn sm" href="/admin/email">Email settings</Link></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {error ? <div className="empty">Your admin role doesn&apos;t include communications.</div> : <>
        <form action={suppressEmail} className="row sec" style={{ gap: 8, flexWrap: "wrap", alignItems: "end" }}>
          <label className="f">Add an address<input name="email" type="email" required placeholder="name@example.com" style={{ minWidth: 240 }} /></label>
          <label className="f">Note<input name="note" maxLength={300} placeholder="Why (optional)" /></label>
          <button className="btn sm">Add</button>
        </form>
        <p className="small"><Link href={all ? "/admin/email/suppressions" : "/admin/email/suppressions?all=1"}>{all ? "Show only active entries" : "Include removed entries"}</Link></p>
        {!rows.length ? <div className="empty">No addresses are blocked.</div> : <div className="sc-scroll"><table className="sc-table" data-testid="suppressions">
          <thead><tr><th>Address</th><th>Why</th><th>Since</th><th></th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.email} className={r.removed_at ? "sc-done" : ""}>
              <td className="small">{r.name && <b>{r.name}<br /></b>}{r.email}</td>
              <td className="small">{SUPPRESSION_REASON[r.reason] ?? r.reason}{r.detail && <div className="mut">{r.detail}</div>}</td>
              <td className="small">{when(r.created_at)}{r.removed_at && <div className="mut">Removed {when(r.removed_at)}{r.removed_note ? `: ${r.removed_note}` : ""}</div>}</td>
              <td>{!r.removed_at && <form action={unsuppressEmail} className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                <input type="hidden" name="email" value={r.email} />
                <input name="note" maxLength={300} placeholder={r.reason === "complained" ? "They asked for email again (required)" : "Note (optional)"} required={r.reason === "complained"} style={{ minWidth: 180 }} />
                <button className="btn sm">Remove</button></form>}</td>
            </tr>))}</tbody></table></div>}
      </>}
    </Shell>
  );
}
