// Memberships represent staff in the current app. A single company can be selected
// unambiguously; independent freelancers use the platform mark.
export type FaviconChoice = "platform" | "company" | "personal";
export function faviconChoice(membershipCount: number, isFreelancer: boolean, lookupFailed = false): FaviconChoice {
  if (lookupFailed) return "personal";
  if (membershipCount === 1) return "company";
  if (membershipCount === 0 && isFreelancer) return "platform";
  return "personal";
}

// Generate a small, inert fallback for accounts without an uploaded logo.
export function initialsIcon(name: string): string {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  const first = words[0] ?? "", last = words[words.length - 1] ?? "";
  const initials = (words.length > 1 ? [[...first][0] ?? "", [...last][0] ?? ""] : [...first].slice(0, 2))
    .join("").toUpperCase().replace(/[^\p{L}\p{N}]/gu, "") || "?";
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#8208c9"/><text x="32" y="42" text-anchor="middle" font-family="Arial,sans-serif" font-size="28" font-weight="bold" fill="white">' + initials + '</text></svg>';
}
