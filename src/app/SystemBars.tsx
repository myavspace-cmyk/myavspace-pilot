"use client";
import { useEffect } from "react";
import { syncThemeColorTags } from "@/lib/appearance";
import { connectAppearanceBridge } from "@/lib/twa-bridge";

// Keeps the phone's system bars (where the browser lets a page set them) matched to the appearance on screen:
// after an in-app Light, Dark or System switch, and when the phone changes mode while System is chosen.
// Inside the MyAVSpace Android app it also tells the app about in-app switches, so the app can relaunch with
// matching navigation-bar colors (see src/lib/twa-bridge.ts). In a browser or the installed web app that part is idle.
export default function SystemBars() {
  useEffect(() => {
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const choice = () => document.documentElement.getAttribute("data-app-theme");
    const bridge = connectAppearanceBridge(window, document, choice);
    const sync = () => syncThemeColorTags(document, dark.matches);
    sync();
    dark.addEventListener("change", sync);
    const seen = new MutationObserver(sync);
    seen.observe(document.documentElement, { attributes: true, attributeFilter: ["data-app-theme"] });
    seen.observe(document.head, { childList: true });
    const switched = new MutationObserver(bridge.report);
    switched.observe(document.documentElement, { attributes: true, attributeFilter: ["data-app-theme"] });
    return () => { dark.removeEventListener("change", sync); seen.disconnect(); switched.disconnect(); bridge.dispose(); };
  }, []);
  return null;
}
