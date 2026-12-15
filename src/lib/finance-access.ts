// Who may see and change CLIENT financial records (quotes, change-order prices, client invoices, quote-request prices).
// Owner decision 2026-12-15 (#12 7722109781): in-house technicians are restricted unless separately authorized.
// The database is the authority (financial-privacy.draft.sql: sees_client_finance / writes_client_finance in RLS and RPCs);
// these app checks are defense in depth and also hide pages, links and forms. They fail closed: any error means no access.
import type { SupabaseClient } from "@supabase/supabase-js";
type SB = SupabaseClient;
const MISSING = new Set(["PGRST202", "42883"]);           // function not deployed yet
export type FinanceAccess = { read: boolean; write: boolean; error: boolean };
const NONE: FinanceAccess = { read: false, write: false, error: false };

/** Access for one show, given the viewer's event role and the show's production company. */
export async function clientFinanceAccess(sb: SB, eventId: string, role: string | null, productionOrg: string): Promise<FinanceAccess> {
  if (role === "planner") return { read: true, write: false, error: false };   // the client; their own RPCs check approval rights
  if (role !== "production") return NONE;
  const t = await sb.rpc("is_inhouse_tech", { p_org: productionOrg });
  if (t.error) return { ...NONE, error: true };
  if (t.data !== true) return { read: true, write: true, error: false };
  // In-house technician: read-only, and only if an admin authorized it (needs the reviewed migration; until then: no).
  const g = await sb.rpc("sees_client_finance", { p_event: eventId });
  if (g.error) return { ...NONE, error: !MISSING.has(String(g.error.code)) };
  return { read: g.data === true, write: false, error: false };
}

/** Company-wide lists (billing, quote requests): in-house technicians never get them. */
export async function orgFinanceAccess(sb: SB, productionOrg: string): Promise<FinanceAccess> {
  const t = await sb.rpc("is_inhouse_tech", { p_org: productionOrg });
  if (t.error) return { ...NONE, error: true };
  return t.data === true ? NONE : { read: true, write: true, error: false };
}

/** For server actions: may the signed-in user write client finance on this show? Returns an error message or null. */
export async function financeWriteDenied(sb: SB, eventId: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return "Not found";
  const [{ data: role, error: re }, ev] = await Promise.all([sb.rpc("event_role", { p_event: eventId }), sb.from("events").select("production_org").eq("id", eventId).maybeSingle()]);
  if (re || ev.error || !ev.data) return "Not found";
  const a = await clientFinanceAccess(sb, eventId, role as string | null, (ev.data as { production_org: string }).production_org);
  return a.write ? null : "Only the production company's office staff can change quotes, change orders and invoices.";
}
