// Bulk and single-account changes (memberships and accounts). The database previews, checks permissions, applies and audits;
// this file only turns form fields into the parameters each action takes.
export type BatchKind = "membership" | "account";

export const MEMBERSHIP_ACTIONS: Record<string, string> = {
  change_plan: "Change plan (upgrade or downgrade)",
  comp: "Make complimentary until a date",
  end_comp: "End complimentary period",
  extend_trial: "Extend free trial",
  discount: "Apply a discount",
  end_discount: "Remove discount",
  waive_fees: "Waive platform fees until a date",
  premium_access: "Grant temporary premium features",
  renewal: "Change renewal settings",
  apply_promo: "Apply a promo code",
  lock_price: "Keep current (legacy) price",
  pause: "Suspend membership access",
  resume: "Restore membership access",
  cancel: "Cancel membership",
};
export const ACCOUNT_ACTIONS: Record<string, string> = {
  approve: "Approve", pending: "Set to pending", reject: "Reject", block: "Block", unblock: "Unblock",
  suspend: "Suspend until a date", reactivate: "Reactivate (end suspension)", add_note: "Add an internal note",
};
// Which inputs each action shows.
export const FIELDS: Record<string, string[]> = {
  change_plan: ["plan", "interval", "consent", "start_trial"], comp: ["until"], extend_trial: ["days"], discount: ["pct", "amount", "until_opt"],
  waive_fees: ["until"], apply_promo: ["code"], premium_access: ["plan", "until"], renewal: ["auto_renew", "renews_on", "expires_on"], lock_price: [],
  pause: [], resume: [], cancel: [], end_comp: [], end_discount: [],
  approve: ["note"], pending: ["note"], reject: ["note"], block: [], unblock: [], suspend: ["until_dt"], reactivate: [], add_note: ["note_req"],
};

const val = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (x: string) => (x === "" ? undefined : Number(x));

// "2026-12-31" typed in Eastern time -> end of that day as an ISO timestamp.
export function etEndOfDay(d: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const asUtc = new Date(`${d}T23:59:00Z`);
  const tz = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" }).formatToParts(asUtc).find((p) => p.type === "timeZoneName")?.value ?? "GMT-5";
  const m = /GMT([+-]\d+)/.exec(tz);
  return new Date(asUtc.getTime() - (m ? Number(m[1]) : -5) * 3600_000).toISOString();
}

export function paramsFrom(action: string, f: FormData): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  for (const k of FIELDS[action] ?? []) {
    const x = val(f, k);
    if (k === "plan" && x) p.plan = x;
    else if (k === "interval" && x) p.interval = x;
    else if (k === "consent") p.consent = f.get("consent") === "1";
    else if (k === "start_trial") p.start_trial = f.get("start_trial") === "1";
    else if ((k === "until" || k === "until_opt") && x) p.until = x;
    else if (k === "until_dt" && x) p.until = etEndOfDay(x);
    else if (k === "days") p.days = num(x);
    else if (k === "pct" && x) p.pct = num(x);
    else if (k === "amount" && x) p.amount = num(x);
    else if (k === "auto_renew" && x) p.auto_renew = x === "on";
    else if ((k === "renews_on" || k === "expires_on") && x) p[k] = x;
    else if ((k === "note" || k === "note_req") && x) p.note = x;
    else if (k === "code" && x) p.code = x.toUpperCase();
  }
  return p;
}

export const describeParams = (p: Record<string, unknown> | null | undefined) =>
  Object.entries(p ?? {}).filter(([, v]) => v !== false && v !== null && v !== "").map(([k, v]) => `${k.replace("_", " ")}: ${String(v)}`).join(" · ");

export const actionLabel = (kind: string, a: string) => (kind === "membership" ? MEMBERSHIP_ACTIONS[a] : ACCOUNT_ACTIONS[a]) ?? a;
