export const PLATFORM_LOGO_KINDS = ["app_icon", "header", "sidebar", "sidebar_dark"] as const;
export type PlatformLogoKind = typeof PLATFORM_LOGO_KINDS[number];
export type PlatformLogoAsset = { version: number; hasLogo: boolean };
export type PlatformLogoAssets = Record<PlatformLogoKind, PlatformLogoAsset>;
export const isPlatformLogoKind = (v: unknown): v is PlatformLogoKind =>
  typeof v === "string" && (PLATFORM_LOGO_KINDS as readonly string[]).includes(v);
export function parsePlatformLogoAssets(v: unknown): PlatformLogoAssets | null {
  if (!v || typeof v !== "object") return null;
  const out = {} as PlatformLogoAssets;
  for (const kind of PLATFORM_LOGO_KINDS) {
    const a = (v as Record<string, unknown>)[kind] as Partial<PlatformLogoAsset> | undefined;
    if (!a || !Number.isSafeInteger(a.version) || (a.version ?? -1) < 0 || typeof a.hasLogo !== "boolean") return null;
    out[kind] = { version: a.version!, hasLogo: a.hasLogo };
  }
  return out;
}
export const platformNavLogoUrl = (kind: "header" | "sidebar" | "sidebar_dark", version: number) =>
  `/api/platform-logo?kind=${kind}&v=${version}`;

// Recommended source dimensions for the platform header logo.
export const HEADER_LOGO_SIZE = { width: 275, height: 150 } as const;
