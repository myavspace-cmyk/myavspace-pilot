// Account workstations: the owner-approved hierarchy (Issue #12), derived ONLY from what the database already says.
// Pure rules, unit-tested. Nothing here grants access: every page and function keeps its own checks.
//
//   Primary workstation        Subaccounts
//   Freelancers                -
//   Staff                      -
//   Labor Providers            Account Executive (needs the company-AE migration; see docs/plans/workstations.md)
//   Production                 Account Executive (needs the company-AE migration), Labor Department
//   Event Planners             -
//   Platform Administration    Super Admin, Account Executive (platform AEs: the existing ae_staff grant)

export type WorkstationKey = "freelancer" | "staff" | "labor_provider" | "production" | "event_planner" | "platform";
export type SubKey = "account_executive" | "labor_department" | "super_admin";
export type Workstation = { key: WorkstationKey; label: string; orgId?: string; orgName?: string; subs: { key: SubKey; label: string; href: string }[] };

export const WORKSTATION_LABEL: Record<WorkstationKey, string> = {
  freelancer: "Freelancers", staff: "Staff", labor_provider: "Labor Providers", production: "Production",
  event_planner: "Event Planners", platform: "Platform Administration",
};
const SUB_LABEL: Record<SubKey, string> = { account_executive: "Account Executive", labor_department: "Labor Department", super_admin: "Super Admin" };

export type WorkstationInput = {
  isFreelancer: boolean;
  memberships: { org_id: string; role: string; department?: string | null; orgs: { name?: string; kind: string } | null }[];
  inhouseTech: boolean;                 // is_inhouse_tech for the person's company (staff roster)
  admin: { role: string; state?: string } | null; // my_admin(); state "ok" = verified
  platformAe: boolean;                  // ae_access(): existing platform Account Executive grant
  companyAeOrgs?: string[];             // orgs where the person is a company AE (empty until the company-AE migration exists)
};

/** Every workstation this person has, in menu order. A person can have several (for example Production + Platform). */
export function workstations(i: WorkstationInput): Workstation[] {
  const out: Workstation[] = [];
  const companyAe = new Set(i.companyAeOrgs ?? []);
  const sub = (key: SubKey, href: string) => ({ key, label: SUB_LABEL[key], href });
  if (i.isFreelancer) out.push({ key: i.inhouseTech ? "staff" : "freelancer", label: WORKSTATION_LABEL[i.inhouseTech ? "staff" : "freelancer"], subs: [] });
  for (const m of i.memberships) {
    const kind = m.orgs?.kind;
    const base = { orgId: m.org_id, orgName: m.orgs?.name };
    if (kind === "labor") {
      out.push({ key: "labor_provider", label: WORKSTATION_LABEL.labor_provider, ...base,
        subs: companyAe.has(m.org_id) ? [sub("account_executive", "/account-executive")] : [] });
    } else if (kind === "production") {
      const subs = [] as Workstation["subs"];
      if (companyAe.has(m.org_id)) subs.push(sub("account_executive", "/account-executive"));
      // Labor Department sits under Production: its members, and company admins who oversee it.
      if (m.department === "labor" || m.role === "admin") subs.push(sub("labor_department", "/schedule?mode=crew"));
      out.push({ key: "production", label: WORKSTATION_LABEL.production, ...base, subs });
    } else if (kind === "planner") {
      out.push({ key: "event_planner", label: WORKSTATION_LABEL.event_planner, ...base, subs: [] });
    }
  }
  const adminOk = !!i.admin && (i.admin.state === undefined || i.admin.state === "ok");
  if (adminOk || i.platformAe) {
    const subs = [] as Workstation["subs"];
    if (adminOk && i.admin!.role === "super_admin") subs.push(sub("super_admin", "/admin"));
    // Platform AEs never inherit Super Admin: this entry only opens the AE workspace, gated by ae_access().
    if (i.platformAe) subs.push(sub("account_executive", "/account-executive"));
    out.push({ key: "platform", label: WORKSTATION_LABEL.platform, subs });
  }
  return out;
}

/** The workstation the current page belongs to: Platform Administration inside /admin and /account-executive (for
 *  platform AEs), otherwise the person's first company or freelance workstation. */
export function currentWorkstation(list: Workstation[], path: string): Workstation | null {
  const platform = list.find((w) => w.key === "platform");
  if (platform && (path.startsWith("/admin") || (path.startsWith("/account-executive") && platform.subs.some((s) => s.key === "account_executive")))) return platform;
  return list.find((w) => w.key !== "platform") ?? platform ?? null;
}

/** Menu routes that belong to Platform Administration (shown in their own group, never mixed into company menus). */
export const PLATFORM_ROUTES = new Set(["/admin", "/account-executive"]);
