import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

// MAVS Admin (platform) access. The database decides everything: membership, permissions, AAL2, idle lock,
// 8-hour limit and blocked status are all checked live in admin_session_state(). These helpers only route people.
export type AdminPerm = "accounts" | "billing" | "content" | "support" | "advertising" | "communications" | "moderation" | "analytics" | "settings";
export type MyAdmin = { role: string; permissions: AdminPerm[]; state: string; has_factor: boolean; mfa_required: boolean; email_verified: boolean };

export const ROLE_LABEL: Record<string, string> = {
  super_admin: "MAVS Super Admin", account_admin: "Account Admin", billing_admin: "Billing Admin", content_admin: "Content Admin", support_admin: "Support Admin",
};
export const PERM_LABEL: Record<AdminPerm, string> = {
  accounts: "Accounts: sign-ups, approvals, account info, blocking",
  billing: "Billing: plans and memberships",
  content: "Content: positions, quizzes, study materials, gear, evaluation requirements",
  support: "Support: view accounts for authorized inquiries, work the support queue",
  advertising: "Advertising: advertisers, campaigns, placements, ad reports",
  communications: "Communications: messages and templates to members",
  moderation: "Moderation: hide or restore listings, reports and appeals",
  analytics: "Analytics: Reports & Analytics and CSV exports",
  settings: "Settings: feature switches, maintenance mode, platform settings",
};

export async function myAdmin(): Promise<MyAdmin | null> {
  const sb = await createClient();
  const { data } = await sb.rpc("my_admin");
  return ((data as MyAdmin[] | null) ?? [])[0] ?? null;
}

// Only same-site admin paths are accepted as a return address.
export const safeNext = (n: string | null | undefined, fallback = "/admin/signups") =>
  n && /^\/(admin|mavs-admin)(\/|$|\?)/.test(n) && !n.startsWith("//") ? n : fallback;

// Where a signed-in admin goes next, given the database's view of their session.
export function routeFor(state: string, next: string): string {
  const q = `next=${encodeURIComponent(next)}`;
  switch (state) {
    case "ok": return next;
    case "mfa": return `/mavs-admin/verify?${q}`;
    case "enroll": return `/mavs-admin/setup?${q}`;
    case "locked": return `/mavs-admin/verify?mode=unlock&${q}`;
    case "blocked": return "/account-status";
    case "not_admin": return "/";
    default: return `/mavs-admin/login?${q}${state === "expired" ? "&expired=1" : state === "unverified" ? "&err=" + encodeURIComponent("Confirm your email address before signing in as an admin.") : ""}`;
  }
}

export async function clientInfo() {
  const h = await headers();
  return {
    ip: (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown",
    ua: (h.get("user-agent") ?? "").slice(0, 300),
    origin: h.get("origin") ?? `https://${h.get("host")}`,
  };
}

// Server actions in the admin area: send the person to confirm it's them, or to sign in again, when the database says so.
export function adminRedirectFor(err: unknown, here: string): void {
  const m = typeof err === "string" ? err : (err as { message?: string } | null)?.message ?? "";
  if (m.includes("REAUTH_REQUIRED")) redirect(`/mavs-admin/verify?mode=reauth&next=${encodeURIComponent(here)}`);
  const s = /ADMIN_SESSION (\w+)/.exec(m);
  if (s) redirect(routeFor(s[1], here));
}
