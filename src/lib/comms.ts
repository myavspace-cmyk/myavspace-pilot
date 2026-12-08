// Communications (MAVS Admin > Communications): shared types and labels.
export type Audience = { emails?: string[]; categories?: string[]; plans?: string[]; markets?: string[] };
export type Stats = { people: number; in_app: number; read: number; email_held: number; skipped_optout: number; skipped_no_email: number };
export const STATUS: Record<string, [string, string]> = {
  draft: ["Draft", ""], pending_approval: ["Waiting for a second admin", "amber"], scheduled: ["Scheduled", "blue"],
  sending: ["Sending", "blue"], sent: ["Sent", "green"], canceled: ["Canceled", ""],
};
export const CATEGORY: Record<string, [string, string]> = {
  service: ["Service", "Account, security, billing, maintenance. Goes to everyone in the audience."],
  marketing: ["Marketing", "News, promotions, events. Only members who allow it (in-app on by default; email only if they opted in)."],
};
export const CHANNEL: Record<string, string> = { in_app: "In-app (bell + Messages)", email: "Email (held until email is connected)" };
export function audienceText(a: Audience, cat: Record<string, string>) {
  if (a.emails?.length) return `${a.emails.length} specific ${a.emails.length === 1 ? "person" : "people"}`;
  const parts = [a.categories?.length ? a.categories.map((c) => cat[c] ?? c).join(", ") : "All account types",
    a.plans?.length ? `plans: ${a.plans.join(", ")}` : "", a.markets?.length ? `in ${a.markets.join(", ")}` : ""].filter(Boolean);
  return parts.join(" · ");
}
