// Reports & Analytics: the series admin_reports() returns, with labels. Used by the page and the CSV export.
export type Report = Record<string, unknown> & { grain: "week" | "month"; from: string; to: string; buckets: string[] };
export const SERIES: { key: string; label: string; group: string; unit?: string }[] = [
  { key: "signups", label: "New accounts", group: "Growth" },
  { key: "events", label: "Shows created", group: "Work" },
  { key: "offers_sent", label: "Crew offers sent", group: "Work" },
  { key: "offers_confirmed", label: "Crew offers confirmed", group: "Work" },
  { key: "crew_requested", label: "Crew requested (headcount, by work date)", group: "Work" },
  { key: "hours", label: "Approved hours worked (by work date)", group: "Work", unit: "h" },
  { key: "gigs", label: "Gigs posted", group: "Marketplace" },
  { key: "gig_applications", label: "Gig applications", group: "Marketplace" },
  { key: "jobs", label: "Jobs posted", group: "Marketplace" },
  { key: "job_applications", label: "Job applications", group: "Marketplace" },
  { key: "quote_requests", label: "Quote requests (Find AV Services)", group: "Marketplace" },
  { key: "rental_requests", label: "Rental requests", group: "Marketplace" },
  { key: "class_registrations", label: "Class registrations", group: "Skills" },
  { key: "quiz_attempts", label: "Quiz attempts", group: "Skills" },
  { key: "quiz_passes", label: "Quiz passes", group: "Skills" },
  { key: "ad_impressions", label: "Sponsored message views", group: "Advertising" },
  { key: "ad_clicks", label: "Sponsored message clicks", group: "Advertising" },
  { key: "posts", label: "Bulletin posts", group: "Community" },
];
export const nums = (r: Report, k: string) => ((r[k] as (number | string)[] | undefined) ?? []).map(Number);
export const total = (r: Report, k: string) => nums(r, k).reduce((a, b) => a + b, 0);
export const bucketLabel = (d: string, grain: string) => {
  const dt = new Date(`${d}T12:00:00`);
  return grain === "month" ? dt.toLocaleDateString("en-US", { month: "short", year: "2-digit" }) : dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};
export const fmtN = (n: number, unit?: string) => `${Number.isInteger(n) ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { maximumFractionDigits: 1 })}${unit ?? ""}`;
export function range(sp: Record<string, string | undefined>) {
  const today = new Date(); const iso = (d: Date) => d.toISOString().slice(0, 10);
  const back = (days: number) => iso(new Date(today.getTime() - days * 86400000));
  const preset = sp.range ?? (sp.from || sp.to ? "custom" : "90d");
  if (preset === "30d") return { preset, from: back(29), to: iso(today) };
  if (preset === "12m") return { preset, from: back(364), to: iso(today) };
  if (preset === "ytd") return { preset, from: `${today.getFullYear()}-01-01`, to: iso(today) };
  if (preset === "custom" && sp.from && sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) && /^\d{4}-\d{2}-\d{2}$/.test(sp.to)) return { preset, from: sp.from, to: sp.to };
  return { preset: "90d", from: back(89), to: iso(today) };
}
