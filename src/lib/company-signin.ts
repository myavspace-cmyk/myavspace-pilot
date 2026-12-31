// Company sign-in links (/login/<link>), Company Admin phase 1. Link names: 3 to 40 lowercase letters, digits and
// single dashes, starting and ending with a letter or digit (same rule as the database).
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;
export const validSlug = (s: unknown): s is string => typeof s === "string" && SLUG_RE.test(s) && !s.includes("--");
export type CompanySignin = { name: string; slogan: string | null; color: string | null; logo_version: number };
