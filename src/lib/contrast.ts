// Accent colors (Branding Phase B, flag "brand_overrides", ships off). Pure WCAG 2.1 math, MIRRORED EXACTLY in SQL
// (public.brand_derive / public.accent_passes). Shared vectors in tests/fixtures/contrast-vectors.json keep them equal.
// Lightness adjustment: a deterministic integer mix toward black (light mode) or white (dark mode), k/100 per step,
// rounded half-up with integer arithmetic, so TypeScript and SQL produce identical hex values.
export type Mode = "light" | "dark";
export type Derived = { accent: string; hover: string; ink: string; on: string; soft: string };
export const SURFACES: Record<Mode, string[]> = { light: ["#FFFFFF", "#EFEFF3", "#F4F4F6"], dark: ["#17151F", "#13111C", "#0A090F"] };
export const ACCENT_MAX_SHIFT = 25, INK_MAX_SHIFT = 60;
/** Soft highlight background (chips, selected rows): the accent mixed 85-100% toward the card; ink must reach 4.5:1 on it. */
export const SOFT_MIN = 85, SOFT_MAX = 100;   // 100 = the card itself, where ink already passes
const HEX = /^#[0-9A-F]{6}$/;

export const normHex = (x: unknown): string | null => { const s = String(x ?? "").trim().toUpperCase(); return HEX.test(s) ? s : null; };
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c: number[]) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
const lin = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
export const lum = (h: string) => { const [r, g, b] = rgb(h); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
export const ratio = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** Mix toward a target by k percent: floor((c*100 + (t - c)*k + 50) / 100). */
export const mix = (h: string, target: string, k: number) => { const a = rgb(h), t = rgb(target); return hex(a.map((c, i) => Math.floor((c * 100 + (t[i] - c) * k + 50) / 100))); };
const worst = (c: string, m: Mode) => Math.min(...SURFACES[m].map((s) => ratio(c, s)));

export function derive(input: string, m: Mode): Derived | null {
  const h = normHex(input); if (!h) return null;
  const target = m === "light" ? "#000000" : "#FFFFFF";
  let accent: string | null = null, ink: string | null = null;
  for (let k = 0; k <= ACCENT_MAX_SHIFT && !accent; k++) { const c = mix(h, target, k); if (worst(c, m) >= 3) accent = c; }
  for (let k = 0; k <= INK_MAX_SHIFT && !ink; k++) { const c = mix(h, target, k); if (worst(c, m) >= 4.5) ink = c; }
  if (!accent || !ink) return null;
  const on = ratio("#FFFFFF", accent) >= 4.5 ? "#FFFFFF" : ratio("#111111", accent) >= 4.5 ? "#111111" : null;
  if (!on) return null;
  const card = SURFACES[m][0]; let soft: string | null = null;
  for (let k = SOFT_MIN; k <= SOFT_MAX && !soft; k++) { const c = mix(accent, card, k); if (ratio(ink, c) >= 4.5) soft = c; }
  if (!soft) return null;
  return { accent, hover: mix(accent, target, 10), ink, on, soft };
}
export const accentPasses = (input: string) => !!derive(input, "light") && !!derive(input, "dark");

/** Effective accent (null = MyAVSpace brand). Company colors only from the ACTIVE workspace; brand always available. */
export function resolveAccent(o: { on: boolean; source?: string | null; personal?: string | null; company?: string | null }): string | null {
  if (!o.on || o.source === "brand") return null;
  const ok = (c?: string | null) => { const h = normHex(c); return h && accentPasses(h) ? h : null; };
  if (o.source === "personal") return ok(o.personal) ?? ok(o.company);
  return ok(o.company);
}

/** CSS for the app wrapper, built only from derived #RRGGBB values (no user strings reach CSS). Aliases are re-declared
 *  because they resolve at :root. Dark selectors mirror tokens.css. */
export function accentCss(input: string): string | null {
  const L = derive(input, "light"), D = derive(input, "dark"); if (!L || !D) return null;
  const v = (d: Derived) => `--accent:${d.accent};--accent-hover:${d.hover};--accent-ink:${d.ink};--accent-on:${d.on};--brand-soft:${d.soft};--pri:${d.accent};--prih:${d.hover};--prit:${d.ink};--pribg:${d.soft};--onpri:${d.on};--focus:${d.ink}`;
  const sel = ".app[data-accent]";
  return `${sel}{${v(L)}}html:root[data-app-theme=dark] ${sel}{${v(D)}}@media (prefers-color-scheme:dark){html:root:not([data-app-theme=light]) ${sel}{${v(D)}}}`;
}
