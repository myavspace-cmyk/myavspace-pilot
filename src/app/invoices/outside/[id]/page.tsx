// Invoice a company outside MyAVSpace (freelancers only; switch "outside_invoices"). Drafts are edited here; once
// marked sent, the invoice lives on its Download PDF page, where it can be emailed and marked paid or void.
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { saveOutsideInvoice, setOutsideInvoice } from "../actions";
import LinesEditor, { type Line } from "./LinesEditor";
import "../outside.css";

type P = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };
type Client = { id: string; name: string; email: string | null; address: string | null };
type Inv = { id: string; number: string; client_id: string | null; lines: { label: string; qty: number; rate: number }[]; tax_rate: number; due_date: string | null; notes: string | null; status: string };

export default async function OutsideInvoice({ params, searchParams }: P) {
  if (!featureOn("outside_invoices")) notFound();
  const { id } = await params;
  const sp = await searchParams;
  if (id !== "new" && !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await requireUser();
  const sb = s.supabase;
  const [{ data: allowed }, { data: cl }, inv] = await Promise.all([
    sb.rpc("outside_invoice_allowed"),
    sb.rpc("outside_clients_mine"),
    id === "new" ? Promise.resolve({ data: null }) : sb.rpc("outside_invoice_get", { p_id: id }),
  ]);
  if (allowed !== true) {
    return (
      <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/invoices" title="Invoices">
        <div className="head"><div><h1>Invoice an outside company</h1></div></div>
        <div className="empty" data-testid="outside-not-allowed">This is for freelancers. In-house staff and company accounts bill through their company&apos;s Billing page.</div>
      </Shell>
    );
  }
  const x = inv.data as Inv | null;
  if (id !== "new" && !x) notFound();
  if (x && x.status !== "draft") redirect(`/invoices/print/outside/${x.id}`);
  const clients = (cl ?? []) as Client[];
  const lines: Line[] = (x?.lines ?? []).map((l) => ({ label: l.label, qty: String(l.qty), rate: String(l.rate) }));
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/invoices" title="Invoices">
      <div className="head"><div>
        <h1>{x ? `Draft ${x.number}` : "Invoice an outside company"}</h1>
        <p className="sub">For clients who aren&apos;t on MyAVSpace. Only you can see it until you email it.</p>
      </div><Link className="btn" href="/invoices#outside">‹ Invoices</Link></div>
      <Flash msg={sp.msg} err={sp.err} />
      <form action={saveOutsideInvoice} className="box sec oi-form" data-testid="outside-form">
        <input type="hidden" name="id" value={x?.id ?? ""} />
        <fieldset className="oi-client">
          <legend>Bill to</legend>
          <label className="f">Client
            <select name="client" defaultValue={x?.client_id ?? (clients.length ? clients[0].id : "new")} data-testid="outside-client">
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.email ? ` (${c.email})` : ""}</option>)}
              <option value="new">+ New client…</option>
            </select>
          </label>
          <div className="oi-new" data-testid="outside-new-client">
            <p className="small mut">New client (used when &quot;+ New client…&quot; is picked; saved for next time)</p>
            <div className="inl">
              <label className="f">Company name<input name="new_name" maxLength={120} placeholder="e.g. Harbor Hotel" /></label>
              <label className="f">Email<input name="new_email" type="email" maxLength={254} placeholder="billing@company.com" /></label>
            </div>
            <label className="f">Address (optional)<textarea name="new_address" maxLength={400} rows={2} /></label>
          </div>
        </fieldset>
        <LinesEditor initial={lines} tax={x ? String(x.tax_rate) : "0"} />
        <div className="inl" style={{ marginTop: 10 }}>
          <label className="f" style={{ maxWidth: 200 }}>Due date (optional)<input type="date" name="due" defaultValue={x?.due_date ?? ""} /></label>
          <label className="f" style={{ flex: 2 }}>Notes (optional)<input name="notes" maxLength={1000} defaultValue={x?.notes ?? ""} placeholder="e.g. Pay by Zelle or check, net 15" /></label>
        </div>
        <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: "wrap" }}>
          <button className="btn" name="intent" value="draft" data-testid="outside-save">Save draft</button>
          <button className="btn pri" name="intent" value="send" data-testid="outside-send">Mark sent</button>
        </div>
        <p className="small mut" style={{ marginTop: 6 }}>&quot;Mark sent&quot; locks the invoice. Then you can email it to your client and download the PDF. No money moves through MyAVSpace during the pilot.</p>
      </form>
      {x && (
        <form action={setOutsideInvoice} style={{ marginTop: 8 }}>
          <input type="hidden" name="id" value={x.id} /><input type="hidden" name="status" value="delete" />
          <button className="btn sm" data-testid="outside-delete">Delete draft</button>
        </form>
      )}
    </Shell>
  );
}
