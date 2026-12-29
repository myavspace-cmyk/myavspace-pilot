// Job costing (profit per show). Pure helpers shared by the /data pages and tests.
// payFor mirrors public.job_pay in supabase/migrations/20261230010000_job_costing.sql: keep the two in step.

export type OtRule = { ot1_after: number | null; ot1_mult: number; ot2_after: number | null; ot2_mult: number | null };
export type Rate = { hourly: number | null; day: number | null; min: number | null };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Pay for one shift under a company's overtime rule. null when there is no rate (unknown, not zero). */
export function payFor(hours: number | null, rate: Rate | null, rule: OtRule): { pay: number; otHours: number } | null {
  if (!rate || (rate.hourly == null && rate.day == null)) return null;
  const h = Math.max(hours ?? 0, rate.min ?? 0);
  let o1 = 0, o2 = 0;
  if (rule.ot1_after != null && h > rule.ot1_after) {
    o1 = (rule.ot2_after != null ? Math.min(h, rule.ot2_after) : h) - rule.ot1_after;
    if (rule.ot2_after != null && h > rule.ot2_after) o2 = h - rule.ot2_after;
  }
  const m1 = rule.ot1_mult ?? 1, m2 = rule.ot2_mult ?? m1;
  let pay: number;
  if (rate.hourly != null) pay = (h - o1 - o2) * rate.hourly + o1 * rate.hourly * m1 + o2 * rate.hourly * m2;
  else {
    const base = rate.day! / (rule.ot1_after ?? Math.max(h, 1));
    pay = rate.day! + o1 * base * m1 + o2 * base * m2;
  }
  return { pay: r2(pay), otHours: o1 + o2 };
}

/** Checks an overtime rule before it is saved; returns a message, or null when it is fine. */
export function ruleProblem(rule: OtRule): string | null {
  const inRange = (n: number | null) => n == null || (n >= 1 && n <= 24);
  if (!inRange(rule.ot1_after) || !inRange(rule.ot2_after)) return "Overtime thresholds must be between 1 and 24 hours.";
  if (!(rule.ot1_mult >= 1 && rule.ot1_mult <= 3)) return "The overtime multiplier must be between 1 and 3.";
  if (rule.ot2_after != null) {
    if (rule.ot1_after == null) return "Set the first overtime threshold before a second one.";
    if (rule.ot2_after <= rule.ot1_after) return "The second threshold must come after the first.";
    if (rule.ot2_mult == null || rule.ot2_mult < rule.ot1_mult || rule.ot2_mult > 4) return "The second multiplier must be at least the first (up to 4).";
  }
  return null;
}

export const money = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 0 });

/** Margin band for the overview: healthy at 25% and up, thin from 10%, at risk below (or a loss). */
export function marginBand(margin: number | null): "good" | "thin" | "risk" | "none" {
  if (margin == null) return "none";
  return margin >= 25 ? "good" : margin >= 10 ? "thin" : "risk";
}

export type Flags = {
  ot_hours: number; hours_waiting: number; missing_rates: number; addons_waiting: number; addons_unbilled: number;
  subrentals_overdue: number; provider_not_invoiced: boolean; no_approved_quote: boolean;
};

/** Plain-language list of what needs attention on a show, most urgent first. */
export function flagLines(f: Flags): string[] {
  const out: string[] = [];
  const n = (k: number, one: string, many: string) => (k === 1 ? one : many.replace("#", String(k)));
  if (f.addons_waiting) out.push(n(f.addons_waiting, "1 add-on waiting for a price", "# add-ons waiting for a price"));
  if (f.hours_waiting) out.push(n(f.hours_waiting, "1 crew member's hours waiting for approval", "# crew members' hours waiting for approval"));
  if (f.subrentals_overdue) out.push(n(f.subrentals_overdue, "1 sub-rental past its return date", "# sub-rentals past their return date"));
  if (f.addons_unbilled) out.push(n(f.addons_unbilled, "1 approved add-on not on an invoice yet", "# approved add-ons not on an invoice yet"));
  if (f.missing_rates) out.push(n(f.missing_rates, "1 position without a pay rate", "# positions without a pay rate"));
  if (f.ot_hours > 0) out.push(`${f.ot_hours} overtime hour${f.ot_hours === 1 ? "" : "s"}`);
  if (f.provider_not_invoiced) out.push("Outside labor hasn't invoiced yet");
  if (f.no_approved_quote) out.push("No approved quote yet");
  return out;
}

export const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
