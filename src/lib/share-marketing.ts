export const SHARE_WORKSTATIONS = ["freelancer", "staff", "labor_provider", "production", "labor_department", "event_planner", "platform"] as const;
export type ShareWorkstation = typeof SHARE_WORKSTATIONS[number];
export const SHARE_LABELS: Record<ShareWorkstation, string> = {
  freelancer: "Freelance technician", staff: "In-house staff", labor_provider: "Labor provider", production: "Production company",
  labor_department: "Labor department", event_planner: "Event planner", platform: "Platform administration",
};
export function shareWorkstation(input: { freelancer: boolean; inhouse: boolean; kind?: string; role?: string; department?: string | null }): ShareWorkstation {
  if (input.freelancer) return input.inhouse ? "staff" : "freelancer";
  if (input.kind === "labor") return "labor_provider";
  if (input.kind === "planner") return "event_planner";
  if (input.kind === "production") return input.department === "labor" && input.role !== "admin" ? "labor_department" : "production";
  return "platform";
}
export const SHARE_COOKIE = "mavs_share_visit";
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type ShareAction = "copy" | "sms" | "email" | "native" | "qr";
export type ShareDashboard = { code: string; body: string; enabled: boolean; actions: number; visits: number; signups: number };
export type ShareReport = { workstation: ShareWorkstation; body: string; enabled: boolean; version: number; links: number; actions: number; visits: number; signups: number };
export function shareMessage(body: string, link: string) {
  const text = body.trim();
  return text.includes("{link}") ? text.replaceAll("{link}", link) : text + "\n" + link;
}
export function validShareData(v: unknown): v is ShareDashboard {
  if (!v || typeof v !== "object") return false;
  const d = v as ShareDashboard;
  return UUID.test(d.code ?? "") && typeof d.body === "string" && typeof d.enabled === "boolean" &&
    [d.actions, d.visits, d.signups].every(n => Number.isSafeInteger(n) && n >= 0);
}
