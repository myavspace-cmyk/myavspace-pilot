// Private invoice link, for the person an invoice was emailed to (public.invoice_share_send). Works without an account.
// Read-only: the database returns the invoice only while the link is on, unexpired, and the invoice isn't a draft, and
// never returns payment notes. Anything else shows the same "not available" page, so links can't be probed.
// No-index, and no referrer, so the link itself isn't passed on to other sites.
import type { Metadata } from "next";
import { cache } from "react";
import { fmtDate } from "@/app/Shell";
import { createClient } from "@/lib/supabase/server";
import { sharedDoc, type SharedInvoice } from "@/lib/invoice-doc";
import InvoiceDocument from "@/app/invoices/InvoiceDocument";
import PrintButton from "@/app/invoices/print/[kind]/[id]/PrintButton";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ token: string }> };

const load = cache(async (token: string) => {
  if (!/^[0-9a-f]{48}$/.test(token)) return null;
  const sb = await createClient();
  const { data, error } = await sb.rpc("invoice_share_view", { p_token: token });
  if (error || !data) return null;
  const x = data as SharedInvoice & { show_start?: string | null; show_end?: string | null };
  const dates = x.show_start ? fmtDate(x.show_start) + (x.show_end && x.show_end !== x.show_start ? " – " + fmtDate(x.show_end) : "") : undefined;
  return { doc: sharedDoc(x, dates), expires: x.expires_at };
});

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const r = await load((await params).token);
  return { title: r ? r.doc.fileName : "Invoice not available", robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function InvoiceLink({ params }: P) {
  const r = await load((await params).token);
  if (!r) {
    return (
      <div className="auth"><div className="box" data-testid="invoice-link-gone">
        <div className="logo"><i></i>MyAVSpace</div>
        <h2>This invoice link isn&apos;t available</h2>
        <p>It may have expired or been turned off by the sender. Ask them to send it again.</p>
      </div></div>
    );
  }
  return (
    <main className="ip-wrap" data-testid="invoice-link">
      <div className="ip-bar no-print">
        <span className="small mut">Sent to you by {r.doc.from} · link works until {fmtDate(r.expires.slice(0, 10))}</span>
        <PrintButton />
      </div>
      <InvoiceDocument d={r.doc} />
    </main>
  );
}
