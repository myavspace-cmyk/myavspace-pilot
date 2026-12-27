// Memberships represent staff in the current app. A single company can be selected
// unambiguously; independent freelancers use the platform mark.
export type FaviconChoice = "platform" | "company" | "personal";
export function faviconChoice(membershipCount: number, isFreelancer: boolean, lookupFailed = false): FaviconChoice {
  if (lookupFailed) return "personal";
  if (membershipCount === 1) return "company";
  if (membershipCount === 0 && isFreelancer) return "platform";
  return "personal";
}

// Neutral browser icon when no personal logo has been uploaded.
export function personIcon(): string {
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#8208c9"/><g fill="white"><circle cx="32" cy="23" r="10"/><path d="M12 55v-3a20 20 0 0 1 40 0v3z"/></g></svg>';
}
