// A client quote or invoice, ready to download as a PDF (the browser's print dialog), with its status buttons. Only
// admins of the company that wrote it can open it (checked in the database); anyone else gets a plain 404.
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { denyInhouseTech } from "@/lib/office-guard";
import type { ClientDoc } from "@/lib/client-doc";
import PrintButton from "@/app/invoices/print/[kind]/[id]/PrintButton";
import ClientDocument from "../../ClientDocument";
import { copyDoc, setDoc } from "../../actions";
import "../../quotes.css";

type P = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };
const load = cache(async (id: string): Promise<ClientDoc> => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await requireUser();
  await denyInhouseTech(s);
  const { data } = await s.supabase.rpc("client_doc_get", { p_id: id });
  if (!data) notFound();
  return data as ClientDoc;
});
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const d = await load((await params).id);
  return { title: `${d.kind === "invoice" ? "Invoice" : "Quote"} ${d.number} ${d.client_name}`.replace(/[^A-Za-z0-9 _.-]/g, "").slice(0, 80), robots: { index: false, follow: false } };
}
export default async function ClientDocPrint({ params, searchParams }: P) {
  const d = await load((await params).id);
  const sp = await searchParams;
  const set = (status: string, label: string, pri = false) => <form action={setDoc}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="status" value={status} /><button className={`btn sm${pri ? " pri" : ""}`} data-testid={`doc-${status}`}>{label}</button></form>;
  const copy = (kind: string, label: string, pri = false) => <form action={copyDoc}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="kind" value={kind} /><button className={`btn sm${pri ? " pri" : ""}`} data-testid={`doc-copy-${kind}`}>{label}</button></form>;
  const quote = d.kind === "quote";
  return (
    <main className="cd-wrap">
      <div className="cd-bar no-print"><Link className="btn" href={`/billing/quotes?org=${d.org_id}`}>‹ Back</Link><PrintButton /></div>
      <div className="no-print"><Flash msg={sp.msg} err={sp.err} /></div>
      <div className="cd-actions no-print" data-testid="doc-actions">
        {d.status === "draft" && <Link className="btn sm pri" href={`/billing/quotes/${d.id}`}>Edit draft</Link>}
        {quote && ["sent", "accepted"].includes(d.status) && copy("invoice", "Make invoice", true)}
        {quote && d.status === "sent" && <>{set("accepted", "Mark accepted")}{set("draft", "Revise")}</>}
        {!quote && d.status === "sent" && set("paid", "Record payment", true)}
        {["paid", "accepted"].includes(d.status) && set("sent", d.status === "paid" ? "Undo payment" : "Undo accepted")}
        {copy(d.kind, "Duplicate")}
        {["sent", "accepted"].includes(d.status) && set("void", "Void")}
      </div>
      <ClientDocument d={d} />
    </main>
  );
}
