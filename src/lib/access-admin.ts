// Finance and payroll access administration (ships disabled: access_admin). Pure rules shared by the page and the
// server actions; the database functions (migrations 0 and 0b, PR #62) enforce the same rules again, so these checks
// only give a clear message earlier. Nothing here grants anything by itself.

export type AccessKind = "finance" | "payroll";
export type OrgKind = "production" | "labor" | "planner" | string;

export const ACCESS: Record<AccessKind, { label: string; rpc: string; grants: string; log: string; orgKinds: OrgKind[]; explains: string }> = {
  finance: {
    label: "Client finance (read only)",
    rpc: "set_finance_access",
    grants: "finance_access_grants",
    log: "finance_access_log",
    orgKinds: ["production"],
    explains: "Lets an in-house tech read this company's client quotes, invoices and totals. They can never edit or send them.",
  },
  payroll: {
    label: "Crew pay (read only)",
    rpc: "set_payroll_access",
    grants: "payroll_access_grants",
    log: "payroll_access_log",
    // Labor companies: every member already handles crew pay (handles_crew), so a grant would change nothing there.
    orgKinds: ["production"],
    explains: "Lets someone read in-house crew pay rates, booking pay and crew invoices. It doesn't open private roster notes or let them record payments.",
  },
};

export const REASON_MAX = 500;

export type Change = { kind: string; org: string; user: string; on: boolean; reason: string };
export type AdminOrg = { org_id: string; kind: OrgKind };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAccessKind(k: string): k is AccessKind {
  return k === "finance" || k === "payroll";
}

// Returns a message for the person, or null when the change may be sent to the database.
export function validateChange(c: Change, me: string, adminOrgs: AdminOrg[]): string | null {
  if (!isAccessKind(c.kind)) return "Unknown kind of access.";
  if (!UUID.test(c.org) || !UUID.test(c.user)) return "Pick a person.";
  const org = adminOrgs.find((o) => o.org_id === c.org);
  if (!org) return "Only a company admin can change this.";
  if (!ACCESS[c.kind].orgKinds.includes(org.kind)) return "This kind of access doesn't apply to this company.";
  if (c.user === me) return "You can't change your own access.";
  const r = c.reason.trim();
  if (!r) return "Give a reason for this change.";
  if (r.length > REASON_MAX) return `Keep the reason under ${REASON_MAX} characters.`;
  return null;
}

// The database changes these screens rely on aren't applied yet: the function or table is missing. The screens then
// say so and offer no controls (fail closed).
// Who a grant can matter for: admins (and, for pay, labor coordinators) already have the access.
export function grantable(kind: AccessKind, m: { role: string; department: string | null }): boolean {
  if (m.role === "admin") return false;
  return kind === "finance" ? true : m.department !== "labor";
}

export function isMissingDb(e: { code?: string } | null | undefined): boolean {
  return !!e && ["PGRST202", "PGRST205", "42P01", "42883"].includes(e.code ?? "");
}
