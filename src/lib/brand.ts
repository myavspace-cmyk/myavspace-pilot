// Dynamic company branding (ships disabled: company_branding). Pure functions only: which brand a signed-in person
// sees, and the accessible color tokens derived from a company's brand color. Nothing here reads data or touches
// permissions; the Shell passes in what the session already loaded.

export type BrandKind = "platform" | "company";
export type Brand = {
  kind: BrandKind;
  orgId: string | null;          // the one company whose branding applies (null = MyAVSpace)
  name: string;
  slogan: string | null;
  logoDarkUrl?: string | null;   // optional dark-background variant, checked on every request
  logoUrl: string | null;        // this app's own /api/company-logo/<company>?v=<n> path (checked on every request), or null (monogram)
  primary: string | null;        // validated #rrggbb, or null = MyAVSpace colors
  reason: string;                // why this brand was chosen (tests and debugging; never shown)
};

export const PLATFORM: Brand = { kind: "platform", orgId: null, name: "MyAVSpace", slogan: null, logoUrl: null, primary: null, reason: "" };

export type BrandMembership = { org_id: string; orgs: { id: string; name: string; kind: string } | null };
export type OrgBranding = { org_id: string; primary_color: string | null; slogan: string | null; logo_url: string | null };

// Logos are served by this app (src/app/api/company-logo/[org]/route.ts), which asks the database on every request whether
// branding is on and the person is still a member. No signed URLs: nothing outlives a switch-off or a departure.
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function logoPath(orgId: string, version: number): string | null {
  return UUID_RE.test(orgId) && Number.isSafeInteger(version) && version > 0 ? `/api/company-logo/${orgId}?v=${version}` : null;
}
const isLogoPathFor = (u: string, orgId: string) => {
  const m = /^\/api\/company-logo\/([0-9a-f-]{36})\?v=([1-9][0-9]{0,14})$/.exec(u);
  return !!m && m[1] === orgId && UUID_RE.test(orgId);
};

// Who sees which brand:
//  - MyAVSpace platform administrators: MyAVSpace, always.
//  - Freelancers (no company membership): MyAVSpace.
//  - Exactly one company (production, labor or planner; staff, labor and warehouse departments and planners are all
//    members of their company): that company.
//  - Members of more than one company: MyAVSpace, so no company's brand is ever shown next to another company's work.
// Branding is used only if it belongs to that same company (defence in depth against a wrong row).
// inAdminArea: a MAVS platform administrator viewing /admin. The administration area always keeps MyAVSpace
// branding; elsewhere a platform administrator who also belongs to one company sees that company's branding.
// Several companies: MyAVSpace branding until secure company switching (draft PR #34) ships.
export function resolveBrand(memberships: BrandMembership[], inAdminArea: boolean, branding: OrgBranding | null): Brand {
  if (inAdminArea) return { ...PLATFORM, reason: "MyAVSpace administration area" };
  const orgs = [...new Map(memberships.filter((m) => m.orgs).map((m) => [m.org_id, m.orgs!])).values()];
  if (orgs.length === 0) return { ...PLATFORM, reason: "freelancer" };
  if (orgs.length > 1) return { ...PLATFORM, reason: "member of several companies" };
  const org = orgs[0];
  const b = branding && branding.org_id === org.id ? branding : null;
  return {
    kind: "company", orgId: org.id, name: org.name,
    slogan: cleanSlogan(b?.slogan ?? null),
    logoUrl: b?.logo_url && isLogoPathFor(b.logo_url, org.id) ? b.logo_url : null,
    primary: normalizeHex(b?.primary_color ?? null),
    reason: b ? "company branding" : "company without branding settings",
  };
}

export function cleanSlogan(s: string | null): string | null {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, 80) : null;
}

export function normalizeHex(v: string | null): string | null {
  const m = /^#?([0-9a-f]{6})$/i.exec((v ?? "").trim());
  return m ? `#${m[1].toLowerCase()}` : null;
}

export function monogram(name: string): string {
  const w = name.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? "") + (w.length > 1 ? w[w.length - 1][0] : (w[0]?.[1] ?? ""))).toUpperCase() || "?";
}

// ---- color math (WCAG 2.x relative luminance and contrast) ----
type RGB = [number, number, number];
const toRgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const toHex = (c: RGB) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const lin = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
export const luminance = (hex: string) => { const [r, g, b] = toRgb(hex); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
export const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
export const mix = (a: string, b: string, t: number) => { const p = toRgb(a), q = toRgb(b); return toHex([0, 1, 2].map((i) => p[i] + (q[i] - p[i]) * t) as RGB); };

// Move a color toward black or white in small steps until it reaches the contrast target against `bg`.
function reach(color: string, bg: string, target: number, toward: "#000000" | "#ffffff"): string {
  let c = color;
  for (let i = 0; i < 40 && contrast(c, bg) < target; i++) c = mix(c, toward, 0.06);
  return c;
}

// Surfaces from demo.css (light card #ffffff, dark card #17151f).
const LIGHT_BG = "#ffffff", DARK_BG = "#17151f";
export type Tokens = { pri: string; prih: string; prit: string; pribg: string; onpri: string };

// Accessible tokens for one theme. --pri is a fill with --onpri text (>= 4.5:1); --prit is brand-colored text on the
// card surface (>= 4.5:1); --pribg is a tint; --prih the hover fill.
export function tokens(primary: string, theme: "light" | "dark"): Tokens {
  const bg = theme === "light" ? LIGHT_BG : DARK_BG;
  let pri = primary;
  const white = contrast(pri, "#ffffff"), black = contrast(pri, "#000000");
  let onpri = white >= black ? "#ffffff" : "#000000";
  if (contrast(pri, onpri) < 4.5) pri = reach(pri, onpri, 4.5, onpri === "#ffffff" ? "#000000" : "#ffffff");
  if (contrast(pri, onpri) < 4.5) onpri = contrast(pri, "#ffffff") >= contrast(pri, "#000000") ? "#ffffff" : "#000000";
  const prit = reach(primary, bg, 4.5, theme === "light" ? "#000000" : "#ffffff");
  const prih = mix(pri, onpri === "#ffffff" ? "#000000" : "#ffffff", 0.12);
  const pribg = mix(bg, primary, theme === "light" ? 0.1 : 0.22);
  return { pri, prih, prit, pribg, onpri };
}

// The <style> text for a company brand: scoped to the app shell of this page only, light and dark (explicit and
// system), using only validated hex values (no other input reaches the CSS).
export function brandCss(primary: string | null): string {
  const p = normalizeHex(primary);
  if (!p) return "";
  // Besides the core --pri* tokens, the quiz (--qz-*) and calendar heat (--peak*) palettes are MyAVSpace purple by
  // default; they follow the company color too, so buttons, calendars and cards stay consistent.
  const decl = (t: Tokens, theme: "light" | "dark") => {
    const bg = theme === "light" ? LIGHT_BG : DARK_BG;
    const soft = mix(bg, p, theme === "light" ? 0.1 : 0.2), tint = mix(bg, p, theme === "light" ? 0.06 : 0.12), peak2 = mix(bg, p, theme === "light" ? 0.18 : 0.3);
    return `--pri:${t.pri};--prih:${t.prih};--prit:${t.prit};--pribg:${t.pribg};--onpri:${t.onpri};` +
      `--qz-pur:${t.pri};--qz-line:${t.prit};--qz-pur-h:${t.prih};--qz-pur-a:${t.prih};--qz-ink:${t.prit};--qz-soft:${soft};--qz-tint:${tint};` +
      `--peak1:${t.pribg};--peak2:${peak2};--peakline:${t.prit};--peakink:${t.prit}`;
  };
  const L = decl(tokens(p, "light"), "light"), D = decl(tokens(p, "dark"), "dark");
  return `.app[data-brand=company]{${L}}html:root[data-app-theme=dark] .app[data-brand=company]{${D}}` +
    `@media (prefers-color-scheme:dark){html:root:not([data-app-theme=light]) .app[data-brand=company]{${D}}}` +
    `.app[data-brand=company] .qz-btn.pri{color:var(--onpri)}`;
}

// Logo uploads are decoded by src/lib/logo-check.ts (server only, PNG); the database stores and checks only pixels.
