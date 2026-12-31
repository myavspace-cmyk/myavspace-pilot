import type { Viewport } from "next";

// Match the app's light and dark background tokens in demo.css.
export const APPEARANCE_BACKGROUNDS = { light: "#f4f4f6", dark: "#0a090f" } as const;
export type Appearance = "light" | "dark" | "system";
export const appearanceFromCookie = (value: string | undefined): Appearance =>
  value === "light" || value === "dark" ? value : "system";

// Installed apps use a pure white splash in every appearance mode.
export const appearanceLaunchColor = (_value?: string) => "#FFFFFF";

// Chrome stores manifest colors when it installs or updates the app. The splash stays white
// in every mode while system bars follow the selected appearance.
export function appearanceManifestColors(value: string | undefined) {
  const theme = appearanceFromCookie(value);
  const { light, dark } = APPEARANCE_BACKGROUNDS;
  if (theme !== "system") return { theme_color: APPEARANCE_BACKGROUNDS[theme], background_color: appearanceLaunchColor(value) };
  return { theme_color: light, background_color: appearanceLaunchColor(value), color_scheme_dark: { theme_color: dark, background_color: appearanceLaunchColor(value) } };
}

// Color for one <meta name="theme-color"> tag, given the saved choice (the html data-app-theme attribute).
// With Light or Dark every tag carries that choice's color, so a phone in the other mode can't win; in System
// mode each tag keeps the color of its own media query, and a tag without one (left over from a Light or Dark page
// when the switch to System didn't reload) follows the phone.
export function themeColorForTag(choice: string | null | undefined, media: string | null | undefined, deviceDark: boolean): string {
  const theme = appearanceFromCookie(choice ?? undefined);
  if (theme !== "system") return APPEARANCE_BACKGROUNDS[theme];
  if (/prefers-color-scheme:\s*dark/.test(media ?? "")) return APPEARANCE_BACKGROUNDS.dark;
  if (/prefers-color-scheme:\s*light/.test(media ?? "")) return APPEARANCE_BACKGROUNDS.light;
  return APPEARANCE_BACKGROUNDS[deviceDark ? "dark" : "light"];
}

// Keeps the page's theme-color tags (Android's status bar, older iPhone status bars, browser toolbars) matched to
// the appearance on screen. Server rendering sets them per request; this repairs them after an in-app switch
// that doesn't reload the document, and recreates a tag if one was dropped. It never touches the app's header or
// bottom menu, which keep the brand tokens.
export function syncThemeColorTags(doc: Document, deviceDark: boolean): void {
  const choice = doc.documentElement.getAttribute("data-app-theme");
  const tags = Array.from(doc.head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'));
  if (!tags.length) {
    const tag = doc.createElement("meta");
    tag.name = "theme-color";
    tag.content = themeColorForTag(choice, null, deviceDark);
    doc.head.appendChild(tag);
    return;
  }
  for (const tag of tags) {
    const want = themeColorForTag(choice, tag.getAttribute("media"), deviceDark);
    if (tag.content !== want) tag.content = want;
  }
}

export function appearanceViewport(value: string | undefined): Viewport {
  const theme = appearanceFromCookie(value);
  const { light, dark } = APPEARANCE_BACKGROUNDS;
  return {
    colorScheme: theme === "system" ? "light dark" : theme,
    themeColor: theme === "system" ? [
      { media: "(prefers-color-scheme: light)", color: light },
      { media: "(prefers-color-scheme: dark)", color: dark },
      { color: light },
    ] : APPEARANCE_BACKGROUNDS[theme],
  };
}

// ---- Auto-save (Settings > Appearance): picking Light, Dark or System applies it at once and keeps it on this device.
// Same cookie the server reads (layout, install manifest): one year, whole site, SameSite=Lax. Nothing is stored on the
// account or in the database.
export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
export function themeCookie(choice: string, secure = false): string {
  return `theme=${appearanceFromCookie(choice)}; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax${secure ? "; Secure" : ""}`;
}
// Applies a choice to the open page, the way the server renders it: Light or Dark set data-app-theme (and the
// color-scheme tag) on <html>; System removes it so the page follows the device (the CSS uses prefers-color-scheme
// when no data-app-theme is set). SystemBars watches data-app-theme and updates the status-bar colors.
export function applyAppearance(doc: Document, choice: string): Appearance {
  const theme = appearanceFromCookie(choice);
  const html = doc.documentElement;
  if (theme === "system") html.removeAttribute("data-app-theme");
  else html.setAttribute("data-app-theme", theme);
  const scheme = doc.head?.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (scheme) scheme.content = theme === "system" ? "light dark" : theme;
  doc.cookie = themeCookie(theme, doc.location?.protocol === "https:");
  return theme;
}
