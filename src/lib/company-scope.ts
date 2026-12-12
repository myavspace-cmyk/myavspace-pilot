// Company office views (production, labor provider, planner) share the company page styles (pd.css: company theme
// colors, 4px corners, headings, focus). Visual only. Freelancer-only accounts use fx.css; dual-role accounts and a
// failed membership lookup keep the unstyled view (their redesign is the approved workspace proposal).
export function companyStaff(s: { isFreelancer: boolean; membershipsError?: boolean; memberships: { orgs: { kind: string } | null }[] }) {
  const k = s.memberships[0]?.orgs?.kind;
  return !s.isFreelancer && !s.membershipsError && (k === "production" || k === "labor" || k === "planner");
}
