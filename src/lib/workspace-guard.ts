import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { workspaceOrgError, workspacePersonalError, workspaceRecordError } from "@/lib/workspace";

// Write guards for workspace switching. With the feature off they change nothing (RLS and the database functions decide,
// as today). With it on they bind every write to the active workspace, whether or not a cookie was sent.
const deny = (e: string): never => redirect(`/?${new URLSearchParams({ err: e })}`);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Kinds understood by the database helper ws_target_orgs (record -> owning company on the acting side). */
export type RecordKind = "kit" | "task" | "post" | "job" | "class" | "rental_request_event" | "rental_offer_vendor" | "rental_offer_renter"
  | "rental_request" | "labor_invoice_labor" | "labor_invoice_production" | "quote_request_production" | "quote_request_planner" | "brief" | "evaluation"
  | "gig" | "crew_invoice_labor" | "event" | "quote" | "change" | "invoice" | "gear_section" | "gear_line" | "staffing_request" | "offer";

/** Writes that post an org id. */
export async function guardWorkspaceOrg(org: string) {
  const s = await requireUser();
  const e = workspaceOrgError(s, org);
  if (e) deny(e);
}

type Sb = Awaited<ReturnType<typeof requireUser>>["supabase"];
async function owners(sb: Sb, kind: string, id: string) {
  if (!UUID.test(id)) return null;
  const { data, error } = await sb.rpc("ws_target_orgs", { p_kind: kind, p_id: id });
  return error || !Array.isArray(data) ? null : (data as string[]);
}

/** Writes that post a record id: the record's company (for the side this action acts as) must be the active company.
 *  Pass an empty id with optional=true for "new or existing" forms (e.g. save a quote that may not exist yet). */
export async function guardRecord(kind: RecordKind, id: string, optional = false) {
  const s = await requireUser();
  if (!s.workspaceActive || (optional && !id)) return;
  const e = workspaceRecordError(s, s.workspace.kind === "company" && !s.membershipsError ? await owners(s.supabase, kind, id) : null);
  if (e) deny(e);
}

/** The person's own assignment (respond to an offer, submit hours): from the personal workspace, or from the company
 *  workspace of the labor company that staffed it (in-house technicians). */
export async function guardAssignment(offer: string) {
  const s = await requireUser();
  if (!s.workspaceActive || s.workspace.kind === "personal") return;
  const o = await owners(s.supabase, "assignment", offer);
  if (!o || !o.includes(s.workspace.orgId)) deny("This is one of your own bookings. Switch to your personal workspace to answer it.");
}

/** Planner writes (quote requests): with the feature on, the active workspace must be one of the caller's planning
 *  companies, and that company is returned so the write names it explicitly (create_brief_for). Feature off: null, and
 *  the database picks the company as today (it refuses when the caller is in more than one). */
export async function guardPlanner(): Promise<string | null> {
  const s = await requireUser();
  if (!s.workspaceActive) return null;
  const ws = s.workspace;
  const planners = s.allMemberships.filter((m) => m.orgs?.kind === "planner");
  if (s.membershipsError || ws.kind !== "company" || !planners.some((m) => m.org_id === ws.orgId))
    return deny("Switch to your planning company to request quotes.");
  return ws.orgId;
}

/** The person's own writes (apply for a job, register for a class, request an evaluation). */
export async function guardPersonal() {
  const s = await requireUser();
  const e = workspacePersonalError(s);
  if (e) deny(e);
}
