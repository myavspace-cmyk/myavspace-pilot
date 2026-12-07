// Shared by the Memberships admin pages.
export type Payer = { payer: string; payer_kind: string; name: string; email: string | null; category: string; city: string | null; members: number; verified: boolean;
  plan: string | null; plan_name: string | null; status: string | null; interval: string | null; locked_price: number | null; catalog_price: number | null; price_locked: boolean | null;
  monthly: number; auto_renew: boolean | null; trial_ends: string | null; renews_on: string | null; expires_on: string | null; comp_until: string | null;
  discount_pct: number | null; discount_amount: number | null; discount_until: string | null; fee_waiver_until: string | null;
  premium: { plan: string; until: string }[] | null; scheduled: number };
export const CAT: Record<string, string> = { freelancer: "Freelancers", production: "Production Companies", labor: "Labor Providers", planner: "Event Planners", internal: "Internal Staff" };
export const money = (n: number | string | null | undefined) => `$${Number(n ?? 0).toFixed(2)}`;
export const day = (d: string | null) => d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
export function perks(p: Payer): string[] {
  const t = today(); const out: string[] = [];
  if (p.comp_until && p.comp_until >= t) out.push(`Complimentary to ${day(p.comp_until)}`);
  if ((p.discount_pct || p.discount_amount) && (!p.discount_until || p.discount_until >= t)) out.push(`${p.discount_pct ? `${p.discount_pct}% off` : `${money(p.discount_amount)} off`}${p.discount_until ? ` to ${day(p.discount_until)}` : ""}`);
  if (p.fee_waiver_until && p.fee_waiver_until >= t) out.push(`Fees waived to ${day(p.fee_waiver_until)}`);
  for (const g of p.premium ?? []) out.push(`Premium (${g.plan}) to ${day(g.until)}`);
  if (p.price_locked) out.push("Legacy price kept");
  if (p.locked_price !== null && p.catalog_price !== null && Number(p.locked_price) !== Number(p.catalog_price)) out.push(`Legacy price ${money(p.locked_price)}`);
  return out;
}
