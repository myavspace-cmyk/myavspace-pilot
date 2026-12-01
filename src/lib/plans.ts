// Mirrors choose_sandbox_plan() in the database. Prices are placeholders from the demo; nothing is charged.
export type Plan = { code: string; acct: "free" | "production" | "labor" | "planner"; name: string; price: number; pct?: number; trialMonths?: number; features: string[] };
export const PLANS: Plan[] = [
  { code: "free_basic", acct: "free", name: "Basic", price: 0, features: ["Instant gig alerts", "Schedule, bulletin, tasks and invoices"] },
  { code: "free_pro", acct: "free", name: "Pro", price: 9.99, features: ["Everything in Basic", "Pro badge on your profile", "Earnings report", "Priority placement in company searches", "Saved invoice templates", "Calendar sync"] },
  { code: "co_pct", acct: "production", name: "Pay as you do business", price: 0, pct: 3, features: ["3% of completed payments", "10 staff seats included", "$15 per extra seat"] },
  { code: "co_flat", acct: "production", name: "Flat monthly", price: 300, features: ["No percentage fees", "25 staff seats included", "$10 per extra seat"] },
  { code: "lab_pct", acct: "labor", name: "Pay as you do business", price: 0, pct: 3, features: ["3% of completed payments", "10 staff seats included", "$15 per extra seat"] },
  { code: "lab_flat", acct: "labor", name: "Flat monthly", price: 150, features: ["No percentage fees", "25 staff seats included", "$10 per extra seat"] },
  { code: "pl_basic", acct: "planner", name: "Event Planner Basic", price: 0, features: ["1 active event you create", "Find AV Services and quote requests"] },
  { code: "pl_std", acct: "planner", name: "Event Planner Pro", price: 29.95, trialMonths: 3, features: ["Unlimited active events", "3-month free trial", "Everything in Basic"] },
];
export const priceText = (p: Plan) => (p.pct ? `${p.pct}% of completed payments` : p.price > 0 ? `$${p.price.toFixed(2)}/month` : "Free");
