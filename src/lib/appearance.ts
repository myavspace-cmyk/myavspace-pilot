import type { Viewport } from "next";

// Match the app's light and dark background tokens in demo.css.
export const APPEARANCE_BACKGROUNDS = { light: "#f4f4f6", dark: "#0a090f" } as const;
export type Appearance = "light" | "dark" | "system";
export const appearanceFromCookie = (value: string | undefined): Appearance =>
  value === "light" || value === "dark" ? value : "system";

// A manifest has a single color. System mode uses the light launch fallback;
// the page's media-aware theme-color tags handle the device preference.
export const appearanceLaunchColor = (value: string | undefined) =>
  APPEARANCE_BACKGROUNDS[appearanceFromCookie(value) === "dark" ? "dark" : "light"];

// Manifest colors. Chrome builds them into the installed Android app (status bar on launch, navigation bar, splash)
// and refreshes them only when it updates the app, so they can't follow a later switch. For System mode the base
// colors stay light and `color_scheme_dark` (Web App Manifest, w3c/manifest#1207) carries the dark ones for browsers
// that read it; an explicit Light or Dark choice gets that choice only, so the phone's mode can't override it.
export function appearanceManifestColors(value: string | undefined) {
  const theme = appearanceFromCookie(value);
  const { light, dark } = APPEARANCE_BACKGROUNDS;
  if (theme !== "system") return { theme_color: APPEARANCE_BACKGROUNDS[theme], background_color: APPEARANCE_BACKGROUNDS[theme] };
  return { theme_color: light, background_color: light, color_scheme_dark: { theme_color: dark, background_color: dark } };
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
