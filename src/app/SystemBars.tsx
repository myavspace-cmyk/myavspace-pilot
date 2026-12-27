"use client";
import { useEffect, useState } from "react";
import { syncThemeColorTags } from "@/lib/appearance";
import { connectAppearanceBridge } from "@/lib/twa-bridge";

// Keeps the phone's system bars (where the browser lets a page set them) matched to the appearance on screen:
// after an in-app Light, Dark or System switch, and when the phone changes mode while System is chosen.
// Inside the MyAVSpace Android app it also tells the app about in-app switches (src/lib/twa-bridge.ts), and shows an
// "Apply to navigation bar" button when the app reports the bars don't match yet. In a browser or the installed web
// app that part stays idle and nothing is shown.
export default function SystemBars() {
  const [applyLink, setApplyLink] = useState<string | null>(null);
  useEffect(() => {
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const choice = () => document.documentElement.getAttribute("data-app-theme");
    const bridge = connectAppearanceBridge(window, document, choice, Date.now, setApplyLink);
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
  if (!applyLink) return null;
  // Above the bottom menu and the phone's navigation area; uses the app's own button styles (brand tokens).
  return (
    <div role="status" data-testid="apply-system-bars" style={{ position: "fixed", left: 0, right: 0, zIndex: 45, display: "flex", justifyContent: "center",
      bottom: "calc(var(--bottom-height, 52px) + 16px + env(safe-area-inset-bottom))", pointerEvents: "none" }}>
      <a className="btn pri" href={applyLink} style={{ pointerEvents: "auto" }} onClick={() => setApplyLink(null)}>Apply to navigation bar</a>
    </div>
  );
}
