export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
// Live billing is off for the pilot. Nothing in this app charges cards or sends invoices.
export const BILLING_ENABLED = process.env.NEXT_PUBLIC_BILLING_ENABLED === "true" && false;
