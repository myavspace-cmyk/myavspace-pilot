// "Email invoice": send this invoice to one address. The email has no prices in it; it links to a private copy of
// the invoice that works for 30 days without an account, where they can also download the PDF. Replies go to you.
import { fmtDate } from "@/app/Shell";
import Flash from "@/app/Flash";
import { emailInvoice, stopInvoiceLink } from "./actions";

export type Share = { id: string; to_email: string; created_at: string; expires_at: string; revoked_at: string | null; views: number; email_status: string };
const EMAIL_STATUS: Record<string, string> = { queued: "sending", sending: "sending", sent: "delivered to their mail server", failed: "couldn't be delivered", skipped: "not sent" };

export default function EmailInvoice({ kind, id, shares, msg, err, defaultTo }: { kind: string; id: string; shares: Share[]; msg?: string; err?: string; defaultTo?: string }) {
  return (
    <section className="box ip-email no-print" id="email" data-testid="email-invoice" aria-labelledby="email-h">
      <h2 id="email-h">Email this invoice</h2>
      <Flash msg={msg} err={err} />
      <p className="small mut">They get a link to a private copy of this invoice (works for 30 days, no account needed) where they can download the PDF. Replies go to your email address.</p>
      <form action={emailInvoice} className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} />
        <input id="email-to" name="to" aria-label="Email address" type="email" required maxLength={254} autoComplete="email" defaultValue={defaultTo} placeholder="name@company.com" style={{ flex: "1 1 220px", minWidth: 0 }} data-testid="email-invoice-to" />
        <button className="btn pri" data-testid="email-invoice-send">Send</button>
      </form>
      {shares.length > 0 && (
        <ul className="small ip-sent" data-testid="email-invoice-sent">
          {shares.map((x) => {
            const off = !!x.revoked_at || new Date(x.expires_at) <= new Date();
            return (
              <li key={x.id}>
                {x.to_email} · {fmtDate(x.created_at.slice(0, 10))} · {EMAIL_STATUS[x.email_status] ?? x.email_status}
                {x.views > 0 ? ` · opened ${x.views}×` : ""}
                {off ? <span className="mut"> · link off</span> : (
                  <form action={stopInvoiceLink} style={{ display: "inline" }}>
                    <input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} /><input type="hidden" name="share" value={x.id} />
                    {" · "}<button className="linkbtn" data-testid="email-invoice-stop">Turn off link</button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
