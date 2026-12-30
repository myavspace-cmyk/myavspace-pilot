// Plans now live in the database (public.plans, edited at /admin/plans). This is the shape plan_catalog() returns.
export type Plan = { code: string; acct: "free" | "production" | "labor" | "planner"; name: string; price: number; annual_price: number | null; pct: number;
  trial_days: number; features: string[]; limits?: Record<string, unknown>; ad_free: boolean; status: string; promo: boolean; promo_ends: string | null; markets: string[]; description: string | null };
export const priceText = (p: Pick<Plan, "price" | "pct">) => (Number(p.pct) > 0 ? `${p.pct}% of completed payments` : Number(p.price) > 0 ? `$${Number(p.price).toFixed(2)}/month` : "Free");
export const annualText = (p: Pick<Plan, "annual_price">) => (p.annual_price !== null && Number(p.annual_price) > 0 ? `$${Number(p.annual_price).toFixed(2)}/year` : null);
