// Loads every invoice the signed-in person may already see and puts them in one list (src/lib/invoice-hub.ts). Same
// queries, row security and role checks as the old Billing and Invoices pages; no access is added. A failed query is
// reported by name, never shown as zero.
import type { requireUser } from "@/lib/session";
import { orgFinanceAccess } from "@/lib/finance-access";
import { featureOn } from "@/lib/flags";
import { canUse } from "@/lib/client-doc";
import { dayOf, type Dir, type HubInvoice, type HubLine } from "@/lib/invoice-hub";

type S = Awaited<ReturnType<typeof requireUser>>;
export const MAX = 1000;
export type Problem = { dir: Dir; what: string };
type Raw = { label?: string; qty?: number | string; rate?: number | string; amount?: number | string };
const lines = (raw: unknown): HubLine[] => (Array.isArray(raw) ? raw : []).map((l: Raw) => {
  const qty = Number(l.qty) || 0, rate = Number(l.rate) || 0;
  return { label: String(l.label ?? ""), qty, rate, amount: l.amount != null ? Number(l.amount) || 0 : Math.round(qty * rate * 100) / 100 };
});
type Base = { id: string; number: string; total: number | string; status: string; notes?: string | null; paid_note: string | null; created_at: string; paid_at: string | null; lines: unknown };
type ClientRow = { id: string; number: string; kind: string; total: number | string; status: string; due_date: string | null; sent_at: string | null; created_at: string | null; paid_at: string | null; paid_note: string | null; event_id: string;
  events: { name: string; production_org?: string | null; planner_org?: string | null } | null };
type LaborRow = Base & { due_date: string | null; labor_org: string; production_org: string; events: { name: string } | null };
type CrewRow = Base & { user_id: string };
type DocRow = { id: string; kind: string; number: string; status: string; client_name: string; event: string | null; issued: string; due_date: string | null; total: number | string; balance: number | string };
const KIND: Record<string, string> = { deposit: "deposit", progress: "progress invoice", final: "final invoice" };

export async function companyInvoices(s: S) {
  const sb = s.supabase;
  const problems: Problem[] = [];
  const outside = s.memberships.find((m) => m.orgs?.kind === "labor");
  const prod = s.memberships.find((m) => m.orgs?.kind === "production");
  const [handles, coord] = await Promise.all([
    prod && !outside ? sb.rpc("handles_crew", { p_org: prod.org_id }).then((r) => r.data === true) : false,
    prod ? sb.rpc("is_labor_coordinator", { p_org: prod.org_id }).then((r) => r.data === true) : false,
  ]);
  // Freelancers bill an outside labor company's members, or a production company's admins and labor coordinators.
  const crewOrg = outside ?? (handles ? prod : undefined);
  const canPayCrew = outside ? outside.role === "admin" : handles;
  // Client invoices: never from shows run by a production company where this person is an in-house technician. Fails closed.
  const mine = s.memberships.filter((m) => m.orgs?.kind === "production").map((m) => m.org_id);
  const access = await Promise.all(mine.map((o) => orgFinanceAccess(sb, o)));
  const hidden = new Set(mine.filter((_, i) => !access[i].read)), writes = new Set(mine.filter((_, i) => access[i].write));
  const docOrgs = s.memberships.filter((m) => m.role === "admin" && canUse(m.orgs?.kind));
  const LI = "id, number, event_id, total, status, notes, due_date, created_at, paid_note, paid_at, lines, labor_org, production_org, events(name)";
  const none = Promise.resolve({ data: [], error: null });
  const [client, crew, sent, toPay, docs, pays] = await Promise.all([
    sb.from("invoices").select("id, number, kind, total, status, due_date, sent_at, created_at, paid_at, paid_note, event_id, events(name, production_org, planner_org)").neq("status", "void").order("created_at", { ascending: false }).limit(MAX),
    crewOrg ? sb.from("crew_invoices").select("id, number, user_id, lines, total, notes, status, paid_note, created_at, paid_at").eq("labor_org", crewOrg.org_id).neq("status", "void").order("created_at", { ascending: false }).limit(MAX) : none,
    outside ? sb.from("labor_invoices").select(LI).eq("labor_org", outside.org_id).order("created_at", { ascending: false }).limit(MAX) : none,
    prod && coord ? sb.from("labor_invoices").select(LI).eq("production_org", prod.org_id).neq("status", "void").order("created_at", { ascending: false }).limit(MAX) : none,
    Promise.all(docOrgs.map((m) => sb.rpc("client_docs_list", { p_org: m.org_id }))),
    Promise.all(docOrgs.map((m) => sb.rpc("client_invoice_payments", { p_org: m.org_id }))),
  ]);
  const clientRows = ((client.data ?? []) as unknown as ClientRow[]).filter((r) => !r.events?.production_org || !hidden.has(r.events.production_org));
  const crewRows = (crew.data ?? []) as unknown as CrewRow[], sentRows = (sent.data ?? []) as unknown as LaborRow[], payRows = (toPay.data ?? []) as unknown as LaborRow[];
  const issuedByUs = (r: ClientRow) => !!r.events?.production_org && mine.includes(r.events.production_org);
  const ids = [...new Set([...clientRows.map((r) => (issuedByUs(r) ? r.events?.planner_org : r.events?.production_org)), ...sentRows.map((r) => r.production_org), ...payRows.map((r) => r.labor_org)].filter((x): x is string => !!x))];
  const [orgs, senders] = await Promise.all([
    ids.length ? sb.from("orgs").select("id, name").in("id", ids) : none,
    crewOrg && crewRows.length ? sb.rpc("crew_invoice_senders", { p_org: crewOrg.org_id }) : none,
  ]);
  const org = new Map(((orgs.data ?? []) as { id: string; name: string }[]).map((o) => [o.id, o.name]));
  const person = new Map(((senders.data ?? []) as { user_id: string; full_name: string }[]).map((p) => [p.user_id, p.full_name]));
  const hasIn = mine.length > hidden.size || !!outside, hasOut = !!crewOrg || (!!prod && coord) || s.memberships.some((m) => m.orgs?.kind === "planner") || clientRows.some((r) => !issuedByUs(r));
  if (client.error) problems.push({ dir: mine.length ? "in" : "out", what: "invoices" });
  if (crew.error) problems.push({ dir: "out", what: "crew invoices" });
  if (sent.error) problems.push({ dir: "in", what: "invoices to production companies" });
  if (toPay.error) problems.push({ dir: "out", what: "labor company invoices" });
  if (docs.some((d) => d.error)) problems.push({ dir: "in", what: "client invoices" });

  const list: HubInvoice[] = [];
  for (const r of clientRows) {
    const ours = issuedByUs(r), money = `/events/${r.event_id}/money`;
    list.push({ id: r.id, source: "client", dir: ours ? "in" : "out", number: r.number, who: org.get((ours ? r.events?.planner_org : r.events?.production_org) ?? "") ?? (ours ? "Client" : "Production company"),
      what: [r.events?.name, KIND[r.kind]].filter(Boolean).join(", "), total: Number(r.total), owed: Number(r.total), status: r.status, due: r.due_date, issued: dayOf(r.sent_at ?? r.created_at), paid: dayOf(r.paid_at),
      open: money, pdf: `/invoices/print/client/${r.id}`, paidNote: r.paid_note, act: r.status === "sent" ? (ours ? (writes.has(r.events!.production_org!) ? "record" : undefined) : "how") : undefined, href: money });
  }
  const labor = (r: LaborRow, dir: Dir): HubInvoice => ({ id: r.id, source: "labor", dir, number: r.number, who: org.get(dir === "in" ? r.production_org : r.labor_org) ?? (dir === "in" ? "Production company" : "Labor company"),
    what: r.events?.name ?? "Show", total: Number(r.total), owed: Number(r.total), status: r.status, due: r.due_date, issued: dayOf(r.created_at), paid: dayOf(r.paid_at), open: `/invoices/print/labor/${r.id}`, pdf: `/invoices/print/labor/${r.id}`,
    lines: lines(r.lines), notes: r.notes, paidNote: r.paid_note, act: r.status !== "sent" ? undefined : dir === "out" ? "pay-labor" : outside?.role === "admin" ? "void-labor" : undefined });
  list.push(...sentRows.map((r) => labor(r, "in")), ...payRows.map((r) => labor(r, "out")));
  for (const r of crewRows) {
    const l = lines(r.lines);
    list.push({ id: r.id, source: "crew", dir: "out", number: r.number, who: person.get(r.user_id) ?? "Crew member", what: l.length === 1 ? l[0].label : `${l.length} shifts`, total: Number(r.total), owed: Number(r.total), status: r.status, due: null,
      issued: dayOf(r.created_at), paid: dayOf(r.paid_at), open: `/invoices/print/crew/${r.id}`, pdf: `/invoices/print/crew/${r.id}`, lines: l, notes: r.notes, paidNote: r.paid_note, act: r.status === "sent" && canPayCrew ? "pay-crew" : undefined });
  }
  const paidAt = new Map(pays.flatMap((p) => (p.data ?? []) as { id: string; paid_at: string }[]).map((p) => [p.id, p.paid_at]));
  for (const r of docs.flatMap((d) => (d.data ?? []) as DocRow[]).filter((d) => d.kind === "invoice")) {
    const view = `/billing/quotes/print/${r.id}`;
    list.push({ id: r.id, source: "doc", dir: "in", number: r.number, who: r.client_name, what: r.event || "Client invoice", total: Number(r.total), owed: Number(r.balance), status: r.status, due: r.due_date, issued: r.issued, paid: dayOf(paidAt.get(r.id)),
      open: r.status === "draft" ? `/billing/quotes/${r.id}` : view, pdf: view, act: r.status === "sent" ? "record" : undefined, href: view });
  }
  const full = [client, crew, sent, toPay].some((r) => (r.data ?? []).length >= MAX) || docs.some((d) => ((d.data ?? []) as unknown[]).length >= 500);
  return { list, problems, full, hasIn, hasOut: hasOut || !hasIn, outside, prod, writes, docAdmin: docOrgs.length > 0, labor: !!outside };
}

export async function ownInvoices(s: S) {
  const sb = s.supabase;
  const outsideOn = featureOn("outside_invoices");
  const none = Promise.resolve({ data: [], error: null });
  const [crew, out] = await Promise.all([
    sb.from("crew_invoices").select("id, number, lines, total, notes, status, paid_note, created_at, paid_at, orgs(name)").eq("user_id", s.user.id).order("created_at", { ascending: false }).limit(MAX),
    outsideOn ? sb.rpc("outside_invoices_mine") : none,
  ]);
  const problems: Problem[] = [];
  if (crew.error) problems.push({ dir: "in", what: "your invoices" });
  if (out.error) problems.push({ dir: "in", what: "your outside invoices" });
  const list: HubInvoice[] = ((crew.data ?? []) as unknown as (Base & { orgs: { name: string } | null })[]).map((r) => {
    const l = lines(r.lines), pdf = `/invoices/print/crew/${r.id}`;
    return { id: r.id, source: "crew", dir: "in", number: r.number, who: r.orgs?.name ?? "Labor company", what: l.length === 1 ? l[0].label : `${l.length} shifts`, total: Number(r.total), owed: Number(r.total), status: r.status, due: null,
      issued: dayOf(r.created_at), paid: dayOf(r.paid_at), open: pdf, pdf, lines: l, notes: r.notes, paidNote: r.paid_note, act: r.status === "sent" ? "void-crew" : undefined };
  });
  for (const r of (out.data ?? []) as { id: string; number: string; client_name: string; total: number | string; status: string; due_date: string | null; created_at: string; sent_at: string | null; paid_at: string | null }[]) {
    const view = `/invoices/print/outside/${r.id}`;
    list.push({ id: r.id, source: "outside", dir: "in", number: r.number, who: r.client_name, what: "Outside client", total: Number(r.total), owed: Number(r.total), status: r.status, due: r.due_date, issued: dayOf(r.sent_at ?? r.created_at), paid: dayOf(r.paid_at),
      open: r.status === "draft" ? `/invoices/outside/${r.id}` : view, pdf: view, act: r.status === "sent" ? "record" : undefined, href: view });
  }
  return { list, problems, full: (crew.data ?? []).length >= MAX || ((out.data ?? []) as unknown[]).length >= 200 };
}
