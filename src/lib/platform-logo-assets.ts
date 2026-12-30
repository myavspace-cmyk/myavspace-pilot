export const PLATFORM_LOGO_KINDS = ["app_icon", "header", "sidebar", "sidebar_dark", "watermark", "watermark_dark", "favicon"] as const;
// Slots added by 20261230040000_platform_logos_everywhere; hidden in the editor until that migration is applied.
const NEWER_KINDS = new Set<string>(["watermark", "watermark_dark", "favicon"]);
// Logos anyone may load (public site, sign-in pages, profiles, emails). Side-menu logos keep their own rules.
export const PUBLIC_LOGO_KINDS = ["header", "watermark", "watermark_dark", "favicon"] as const;
export type PublicLogoKind = typeof PUBLIC_LOGO_KINDS[number];
export const isPublicLogoKind = (v: unknown): v is PublicLogoKind => typeof v === "string" && (PUBLIC_LOGO_KINDS as readonly string[]).includes(v);
export type PlatformLogoKind = typeof PLATFORM_LOGO_KINDS[number];
export type PlatformLogoAsset = { version: number; hasLogo: boolean; missing?: boolean };
export type PlatformLogoAssets = Record<PlatformLogoKind, PlatformLogoAsset>;
export const isPlatformLogoKind = (v: unknown): v is PlatformLogoKind =>
  typeof v === "string" && (PLATFORM_LOGO_KINDS as readonly string[]).includes(v);
export function parsePlatformLogoAssets(v: unknown): PlatformLogoAssets | null {
  if (!v || typeof v !== "object") return null;
  const out = {} as PlatformLogoAssets;
  for (const kind of PLATFORM_LOGO_KINDS) {
    const a = (v as Record<string, unknown>)[kind] as Partial<PlatformLogoAsset> | undefined;
    if (!a && NEWER_KINDS.has(kind)) { out[kind] = { version: 0, hasLogo: false, missing: true }; continue; }
    if (!a || !Number.isSafeInteger(a.version) || (a.version ?? -1) < 0 || typeof a.hasLogo !== "boolean") return null;
    out[kind] = { version: a.version!, hasLogo: a.hasLogo };
  }
  return out;
}
export const platformNavLogoUrl = (kind: Exclude<PlatformLogoKind, "app_icon">, version: number) =>
  `/api/platform-logo?kind=${kind}&v=${version}`;

// Stable addresses for the public logos: each redirects to the newest upload, or to the built-in image when there is none.
export const LOGO_FILE: Record<string, PublicLogoKind> = { "header.png": "header", "watermark.png": "watermark", "watermark-dark.png": "watermark_dark", "favicon.png": "favicon" };
export const BUILT_IN: Record<PublicLogoKind, string> = {
  header: "/brand/logo-watermark-white.png", watermark: "/brand/logo-watermark-dark.png",
  watermark_dark: "/brand/logo-watermark-white.png", favicon: "/brand-logo/favicon-white.svg",
};
export const logoAddress = (kind: PublicLogoKind) => `/brand-logo/${Object.keys(LOGO_FILE).find((f) => LOGO_FILE[f] === kind)}`;

// Recommended source dimensions for the platform header logo.
export const HEADER_LOGO_SIZE = { width: 275, height: 150 } as const;
