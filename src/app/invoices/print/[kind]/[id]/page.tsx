// Printable invoice (Download PDF): client, labor and crew invoices. The browser's print dialog saves it as a PDF, the
// same way call sheets do. Read-only. Each type keeps its existing access rules: row security on the invoice itself,
// plus the same page checks as where the invoice is shown today (show role and client-finance access for client
// invoices; in-house technicians kept out of company billing). Anything not allowed is a plain 404.
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fmtDate } from "@/app/Shell";
import { requireUser } from "@/lib/session";
import { clientFinanceAccess } from "@/lib/finance-access";
import { denyInhouseTech } from "@/lib/office-guard";
import { clientDoc, crewDoc, KINDS, laborDoc, outsideDoc, type InvoiceDoc } from "@/lib/invoice-doc";
import InvoiceDocument from "@/app/invoices/InvoiceDocument";
import { featureOn } from "@/lib/flags";
import PrintButton from "./PrintButton";
import EmailInvoice, { type Share } from "./EmailInvoice";
import OutsideStatus from "@/app/invoices/outside/OutsideStatus";
import Flash from "@/app/Flash";
import "./invoice-print.css";

type P = { params: Promise<{ kind: string; id: string }>; searchParams?: Promise<Record<string, string | undefined>> };
const UUID = /^[0-9a-f-]{36}$/i;

// Cached per request: the page title and the page share one lookup.
const OUT = ["sent", "paid"];
type Loaded = InvoiceDoc & { canSend: boolean; emailTo?: string };
const load = cache(async (kind: string, id: string): Promise<Loaded> => {
  if (!(KINDS as readonly string[]).includes(kind) || !UUID.test(id)) notFound();
  const s = await requireUser();
  const sb = s.supabase;
  const names = async (ids: (string | null | undefined)[]) => {
    const want = ids.filter((x): x is string => !!x);
    const { data } = want.length ? await sb.from("orgs").select("id, name").in("id", want) : { data: [] };
    return new Map(((data ?? []) as { id: string; name: string }[]).map((o) => [o.id, o.name]));
  };
  if (kind === "client") {
    const { data: inv } = await sb.from("invoices").select("id, number, kind, lines, subtotal, tax_rate, total, due_date, notes, status, sent_at, created_at, paid_at, paid_note, event_id").eq("id", id).maybeSingle();
    if (!inv) notFound();
    const { data: role } = await sb.rpc("event_role", { p_event: inv.event_id });
    if (role !== "planner" && role !== "production") notFound();
    const { data: ev } = await sb.from("events").select("name, start_date, end_date, planner_org, production_org").eq("id", inv.event_id).maybeSingle();
    if (!ev) notFound();
    const access = await clientFinanceAccess(sb, inv.event_id, role, ev.production_org);
    if (!access.read) notFound();
    const n = await names([ev.production_org, ev.planner_org]);
    const dates = ev.start_date ? fmtDate(ev.start_date) + (ev.end_date && ev.end_date !== ev.start_date ? " – " + fmtDate(ev.end_date) : "") : undefined;
    return { ...clientDoc(inv, { event: inv.event_id, show: ev.name, showDates: dates, from: n.get(ev.production_org) ?? "Production company", to: n.get(ev.planner_org) ?? "Client" }),
      canSend: role === "production" && access.write && OUT.includes(inv.status) };
  }
  if (kind === "outside") {
    // A freelancer's invoice to an outside company (switch "outside_invoices"): only its sender can open it.
    if (!featureOn("outside_invoices")) notFound();
    const { data: x } = await sb.rpc("outside_invoice_get", { p_id: id });
    if (!x) notFound();
    const inv = x as Parameters<typeof outsideDoc>[0] & { client_email: string | null };
    return { ...outsideDoc(inv, { from: s.profile?.full_name || "Crew member" }), canSend: OUT.includes(inv.status), emailTo: inv.client_email ?? undefined };
  }
  if (kind === "labor") {
    await denyInhouseTech(s);
    const { data: inv } = await sb.from("labor_invoices").select("id, number, lines, total, notes, due_date, status, created_at, paid_at, paid_note, labor_org, production_org, events(name)").eq("id", id).maybeSingle();
    if (!inv) notFound();
    const n = await names([inv.labor_org, inv.production_org]);
    const sender = s.memberships.some((m) => m.org_id === inv.labor_org);
    return { ...laborDoc(inv, { show: (inv.events as unknown as { name: string } | null)?.name ?? "Show", from: n.get(inv.labor_org) ?? "Labor company", to: n.get(inv.production_org) ?? "Production company",
      sender }), canSend: sender && OUT.includes(inv.status) };
  }
  const { data: inv } = await sb.from("crew_invoices").select("id, number, user_id, labor_org, lines, total, notes, status, paid_note, created_at, paid_at, orgs(name)").eq("id", id).maybeSingle();
  if (!inv) notFound();
  const own = inv.user_id === s.user.id;
  if (!own) await denyInhouseTech(s);
  let sender = own ? s.profile?.full_name ?? "Crew member" : "Crew member";
  if (!own) {
    const { data: who } = await sb.rpc("crew_invoice_senders", { p_org: inv.labor_org });
    sender = ((who ?? []) as { user_id: string; full_name: string }[]).find((w) => w.user_id === inv.user_id)?.full_name ?? sender;
  }
  return { ...crewDoc(inv, { from: sender, to: (inv.orgs as unknown as { name: string } | null)?.name ?? "Labor company", own }), canSend: own && OUT.includes(inv.status) };
});

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { kind, id } = await params;
  const doc = await load(kind, id);
  return { title: doc.fileName, robots: { index: false, follow: false } };
}

export default async function InvoicePrint({ params, searchParams }: P) {
  const { kind, id } = await params;
  const sp = (await searchParams) ?? {};
  const d = await load(kind, id);
  // Email this invoice (switch "invoice_email"): only the side that sent it. The database checks the same rule again.
  const email = featureOn("invoice_email") && d.canSend;
  const shares = email ? ((await (await requireUser()).supabase.rpc("invoice_shares_list", { p_kind: kind, p_id: id })).data ?? []) as Share[] : [];
  return (
    <main className="ip-wrap">
      <div className="ip-bar no-print">
        <Link className="btn" href={d.back}>‹ Back</Link>
        <PrintButton />
      </div>
      <InvoiceDocument d={d} />
      {kind === "outside" && !email && (sp.msg || sp.err) && <div className="no-print" style={{ maxWidth: 816, margin: "12px auto 0" }}><Flash msg={sp.msg} err={sp.err} /></div>}
      {kind === "outside" && <OutsideStatus id={id} status={d.status} />}
      {email && <EmailInvoice kind={kind} id={id} shares={shares} msg={sp.msg} err={sp.err} defaultTo={d.emailTo} />}
    </main>
  );
}
