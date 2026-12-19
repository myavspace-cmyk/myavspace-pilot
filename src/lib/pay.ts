// Pay display rules (freelancer pay transparency). Pure. Pay comes from offer_pay, which row-level security shows only to
// the freelancer themselves, the outside labor company that sent the offer, and in-house labor coordinators. Anyone else
// gets no row: that is "hidden", never $0. A missing rate is never counted as $0 in an estimate.
export type Pay = { pay_rate: number | string | null; pay_unit?: string | null } | null | undefined;
const UNIT: Record<string, [string, string]> = { hour: ["/h", "hour"], day: ["/day", "day"], flat: [" flat", "flat"] };

export function payRate(p: Pay): { rate: number; unit: string } | null {
  const one = Array.isArray(p) ? p[0] : p;
  const rate = one?.pay_rate == null ? NaN : Number(one.pay_rate);
  return Number.isFinite(rate) && rate > 0 ? { rate, unit: one?.pay_unit || "hour" } : null;
}

const usd = (n: number) => `$${n.toFixed(2).replace(/\.00$/, "")}`;
/** "$55/h", "$400/day", "$250 flat"; null when there is no usable rate. */
export function payLabel(p: Pay): string | null {
  const r = payRate(p); if (!r) return null;
  return `${usd(r.rate)}${UNIT[r.unit]?.[0] ?? ` per ${r.unit}`}`;
}

/** Estimated pay for one call: hourly x hours, a day rate per call, flat as is. Null when it can't be worked out honestly. */
export function payEstimate(p: Pay, hours: number | null | undefined): number | null {
  const r = payRate(p); if (!r) return null;
  if (r.unit === "hour") return hours != null && Number.isFinite(Number(hours)) && Number(hours) > 0 ? Math.round(r.rate * Number(hours) * 100) / 100 : null;
  if (r.unit === "day" || r.unit === "flat") return r.rate;
  return null;
}

/** Totals for a set of calls; `unknown` counts calls whose pay can't be estimated (shown, never folded in as $0). */
export function payTotal(rows: { pay: Pay; hours: number | null | undefined }[]): { total: number; unknown: number } {
  let total = 0, unknown = 0;
  for (const r of rows) { const e = payEstimate(r.pay, r.hours); if (e == null) unknown++; else total += e; }
  return { total: Math.round(total * 100) / 100, unknown };
}
export const fmtPay = usd;

// What an empty rate means depends on who is looking. send_offer always records a rate, so for the crew member an empty
// rate on their own offer means none was recorded (older offers). For company staff it is usually hidden by design.
// A failed lookup is never shown this way: the rate is read in the same query as the offer, so a failure fails the
// whole list, which shows a load error instead.
export type PayViewer = { kind: "crew" } | { kind: "company"; inHouse: boolean; coordinator: boolean; sentBy?: string | null };
export function payMissing(v: PayViewer): { text: string; reason: "not-recorded" | "hidden" } {
  if (v.kind === "crew") return { text: "Pay not on record: ask the company before accepting", reason: "not-recorded" };
  if (!v.inHouse) return { text: v.sentBy ? `Pay set by ${v.sentBy}` : "Pay set by the labor company", reason: "hidden" };
  return v.coordinator ? { text: "Pay not on record", reason: "not-recorded" } : { text: "Pay visible to labor coordinators", reason: "hidden" };
}

/** Shown wherever an estimate is: pay terms beyond rate and unit aren't recorded, so the estimate can't include them. */
export const ESTIMATE_NOTE = "Estimate: rate × scheduled hours. Doesn't include overtime, minimum calls or unpaid breaks.";
