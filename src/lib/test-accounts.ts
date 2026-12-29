// Test accounts for admins: one sample account per workstation (supabase/migrations/20261230020000_test_accounts.sql).
export const TEST_KEYS = ["freelancer", "staff", "labor_provider", "production", "labor_department", "event_planner"] as const;
export type TestKey = (typeof TEST_KEYS)[number];
export const TEST_ABOUT: Record<TestKey, string> = {
  freelancer: "Independent tech on Test Labor Co's roster: gigs, jobs, classes, invoices.",
  staff: "In-house tech at Test Production Co: own schedule and tasks only.",
  labor_provider: "Admin of Test Labor Co: crew schedule, roster, gigs, billing.",
  production: "Admin of Test Production Co: shows, quotes, crew, warehouse, Data.",
  labor_department: "Labor Department member at Test Production Co: crew and staffing.",
  event_planner: "Admin of Test Event Planners: shows, Find AV Services, quote requests.",
};
