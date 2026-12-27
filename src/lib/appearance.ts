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
