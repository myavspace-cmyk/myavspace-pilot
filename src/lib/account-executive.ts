export const AE_PERMISSIONS = {
  view_accounts: "View assigned accounts",
  notes: "Edit account notes",
  followups: "Manage follow-up dates",
  onboarding: "Track onboarding progress",
  pipeline: "Manage sales pipeline and select production companies",
  outreach: "Draft and send opted-in sales emails",
  quotes: "Create and publish sales quotes",
  commissions: "View own commissions",
} as const;
export type AePermission = keyof typeof AE_PERMISSIONS;
export const ONBOARDING = { not_started: "Not started", in_progress: "In progress", complete: "Complete" } as const;
export function validAePermissions(values: string[]): values is AePermission[] {
  return values.every(v => Object.hasOwn(AE_PERMISSIONS, v)) &&
    new Set(values).size === values.length && (!values.length || values.includes("view_accounts"));
}
