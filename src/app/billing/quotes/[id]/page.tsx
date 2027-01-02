// Write or edit a draft client quote or invoice. Finished documents open on their PDF page instead.
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { companyStaff } from "@/lib/company-scope";
import { requireUser } from "@/lib/session";
import { denyInhouseTech } from "@/lib/office-guard";
import { canUse, type ClientDoc, type DocCompany } from "@/lib/client-doc";
import { addDays, todayIn } from "@/lib/invoice-glance";
import { setDoc } from "../actions";
import Editor from "./Editor";
import "../quotes.css";

type P = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };

export default async function EditClientDoc({ params, searchParams }: P) {
  const { id } = await params;
  const sp = await searchParams;
  if (id !== "new" && !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await requireUser();
  await denyInhouseTech(s);
  let doc: ClientDoc | null = null;
  let org = "";
  let company: DocCompany = {};
  if (id === "new") {
    const orgs = s.memberships.filter((m) => m.role === "admin" && canUse(m.orgs?.kind));
    const m = orgs.find((x) => x.org_id === sp.org) ?? orgs[0];
    if (!m) notFound();
    org = m.org_id;
    const { data } = await s.supabase.rpc("client_doc_settings_get", { p_org: org });
    if (!data) notFound();
    company = data as DocCompany;
  } else {
    const { data } = await s.supabase.rpc("client_doc_get", { p_id: id });
    if (!data) notFound();
    doc = data as ClientDoc;
    if (doc.status !== "draft") redirect(`/billing/quotes/print/${doc.id}`);
    org = doc.org_id;
    company = doc.company;
  }
  const kind = doc?.kind ?? (sp.kind === "invoice" ? "invoice" : "quote");
  const today = todayIn();
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/billing" title="Client quotes & invoices">
      <div className="head"><div><Link href={`/billing/quotes?org=${org}`} className="small mut">← Client quotes &amp; invoices</Link>
        <h1 style={{ marginTop: 6 }}>{doc ? `Draft ${doc.number}` : `New ${kind}`}</h1></div>
        {doc && <Link className="btn" href={`/billing/quotes/print/${doc.id}`} data-testid="doc-preview">Preview saved PDF</Link>}</div>
      <Flash msg={sp.msg} err={sp.err} />
      <Editor key={doc ? doc.id : "new"} id={doc?.id ?? null} org={org} kind={kind} doc={doc} company={company} issued={doc?.issued ?? today}
        due={doc ? doc.due_date ?? "" : kind === "invoice" ? addDays(today, Number(company.terms_days ?? 30)) : ""} />
      {doc && <form action={setDoc} style={{ marginTop: 12 }}><input type="hidden" name="id" value={doc.id} /><input type="hidden" name="status" value="remove" /><button className="btn sm ghost" data-testid="doc-delete">Delete draft</button></form>}
    </Shell>
  );
}
