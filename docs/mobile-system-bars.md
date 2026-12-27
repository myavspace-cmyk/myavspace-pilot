# Phone system bars (Android and iPhone)

The app's own header and bottom menu always keep the brand tokens (`--pri` / `--onpri`): MyAVSpace purple, or the active company's color. This note is about the phone's own bars only: the status bar (clock, battery) and, on Android, the system navigation bar.

Appearance colors: light `#f4f4f6` (dark icons), dark `#0a090f` (light icons).

## What the web app does
- **Server rendering:** `theme-color` tags for the saved choice. In System mode there is one tag per `prefers-color-scheme`, plus a light fallback.
- **`SystemBars` (client):** keeps the tags matched to the screen. It updates live after an in-app switch and when the phone changes mode while System is chosen, and recreates dropped tags. A Light or Dark choice always wins over the phone.
- **Launch background:** the installed app splash uses pure white (`#FFFFFF`) in all appearance modes. System bar colors still follow appearance.
- **Manifest:** `<link rel="manifest" crossorigin="use-credentials">`.
  - Without that attribute, browsers send no cookies with the manifest request. The `theme` cookie never reached the manifest route, so every installed app got the System colors. This was verified in headless Chrome (below).
  - Light or Dark get that choice's system bar colors. System gets light base colors plus `color_scheme_dark` with the dark system bar color. The splash remains white.
- **iPhone:** `apple-mobile-web-app-status-bar-style: default`, a solid bar.
- **Safe areas:** unchanged. No `viewport-fit=cover`, no `black-translucent`, and the bottom menu keeps its `env(safe-area-inset-bottom)` padding.

## Which setting each bar follows
"In-app" means the Light, Dark or System choice in Settings, where System defers to the phone. "Phone" means the phone's own light or dark mode, regardless of the in-app choice.

| Platform and bar | Follows | When it changes | Confidence |
|---|---|---|---|
| Android Chrome tab: status bar and address bar | In-app | Immediately | Logic verified in headless Chrome; device check pending |
| Android installed app (WebAPK): status bar | In-app (page `theme-color`) | Immediately | Reported by Chromium readers; device check pending |
| Android installed app: navigation bar | In-app **at install or last WebAPK update** | Only when Chrome updates the installed app (can take days) or on reinstall | Behavior varies by Chrome version (see below); device check pending |
| Android installed app: splash screen | In-app at install or last update | Same as the navigation bar | Cookie fix verified; device check pending |
| iPhone iOS 15–18 Home Screen app: status bar | In-app (`theme-color`) | Immediately for in-app switches; a phone switch shows after relaunch | Docs and bug reports; device check pending |
| iPhone iOS 26 Home Screen app: status bar | **Neither.** WebKit picks a color from the page: the sticky brand header (purple or the company color), else the body background | When the page changes | Bug reports; no official spec; device check pending |
| iPhone status-bar style (`default`) | Read when the app is added to the Home Screen | Re-add to apply | WebKit bug 260508 |
| Native Android wrapper (TWA), if built: status and navigation bars | Phone by default; in-app only with extra launcher code (untested) | At launch | Official API docs; not built |
| Native iPhone wrapper, if built: status bar | In-app (native code can follow it) | Immediately | Official API docs; not built |

### Android navigation bar details
Chrome paints the installed app's navigation bar from the manifest copy stored in the WebAPK, not from the live page. Other projects that read Chromium source report different inputs per Chrome version: `theme_color` in current releases, `background_color` or the system default in earlier ones. None of them report Chrome reading a dark variant yet; Chromium tracks `color_scheme_dark` support in crbug 383165202. So:
- With the cookie fix, a Light or Dark choice reaches the manifest, and the navigation bar matches that choice after the next WebAPK update.
- System on a dark phone gets the light base color until Chrome reads `color_scheme_dark`.
- Changing the in-app choice later doesn't update the bar until Chrome refreshes the WebAPK.

## Native integration plan (from official documentation, not built)

### Android: Trusted Web Activity (recommended)
- **What it is:** an Android app that opens the site full screen in the user's Chrome (Chrome 72+), verified with Digital Asset Links. If verification fails, the site opens as a Custom Tab with browser UI.
- **Authentication preserved:** the site runs in Chrome and shares cookies and stored data with it, so a user signed in in Chrome is also signed in in the app. Email sign-in and reset links keep working in Chrome.
- **Bar colors:** `TrustedWebActivityIntentBuilder.setDefaultColorSchemeParams` / `setColorSchemeParams(COLOR_SCHEME_DARK, …)` take `CustomTabColorSchemeParams` with toolbar (status bar), navigation bar and divider colors per scheme. Bubblewrap exposes these as `themeColor` / `themeColorDark` and `navigationColor` / `navigationColorDark`. The draft is in `native/android-twa/twa-manifest.json`.
- **Following the in-app choice:** by default the scheme follows the phone. To follow an in-app override, a custom launcher would set the color scheme from a value the page passes to the app through a URL or intent (the TWA docs allow coordinating through URLs and intents). Not designed in detail or tested.
- **Steps:**
  1. Install JDK 17, the Android command-line tools and Bubblewrap on a computer (free). This workspace can't install them.
  2. `bubblewrap init --manifest=<site>/manifest.webmanifest`, then apply the draft colors.
  3. `bubblewrap build`, which creates a signing key.
  4. Publish `/.well-known/assetlinks.json` with the key's SHA-256 fingerprint. **This is a production deployment and needs your approval.**
  5. Test with `adb install app-release-signed.apk` on a phone or emulator (free; no store needed).
  6. Optional: Play Store distribution needs a Google Play developer account (**one-time fee**, out of scope now). Play App Signing adds a second fingerprint to `assetlinks.json`.
- **Risks:**
  - Without assetlinks, it falls back to a Custom Tab with browser UI.
  - On phones whose default browser doesn't support TWA, it falls back to a Custom Tab.

### iPhone: native shell (only if needed; higher cost and risk)
- **What it is:** a small Swift app hosting the site in `WKWebView`.
  - The status bar is set with `preferredStatusBarStyle` (`.darkContent` on light, `.lightContent` on dark) plus `setNeedsStatusBarAppearanceUpdate()`.
  - It can follow the in-app choice through a `WKScriptMessageHandler` message sent from `SystemBars`.
  - This is the only way to get an appearance-colored status bar under the brand header on iOS 26.
- **Authentication impact:**
  - `WKWebView` keeps its own data store (`WKWebsiteDataStore.default()`, persistent per app), so users sign in again inside the app.
  - Email links (sign-in, password reset) open in Safari unless Universal Links are set up. That needs the Associated Domains capability, which requires the paid Apple Developer Program.
- **Costs and limits:**
  - **Building:** needs a Mac with Xcode.
  - **Free Personal Team:** on-device testing only, on up to 3 devices; the app expires after 7 days; no Associated Domains.
  - **Store distribution:** the App Store and TestFlight need the Apple Developer Program (**annual fee**, out of scope now).
  - **App Review risk:** Guideline 4.2 says an app should do more than a repackaged website, and pure web wrappers are often rejected.
- **Steps:**
  1. Build a Xcode project with a single `WKWebView` view controller.
  2. Add the status-bar style handling and the message handler.
  3. Test on your own iPhone with a free Personal Team. This needs a Mac, which isn't available to this session.

### Recommendation
Ship the web fixes first, since they cost nothing and keep sign-in unchanged. Then, if the Android navigation bar still matters, build and side-load the TWA for testing (free), with assetlinks deployed only on your approval. Treat the iPhone native shell as a later decision because of cost, sign-in changes and App Review risk.

## Testing status
- **Verified in headless Chrome on this workspace:**
  - The theme-color sync passed 17 scenarios.
  - Chrome's own manifest loader received **no cookie** with the old link and **the cookie** with the fixed link. The manifest colors came out correct for Light, Dark and System, with and without the app's service worker: 12 of 12.
- **Unit tests:** manifest colors, tag colors, the manifest link, service-worker passthrough, wiring, and the draft TWA colors.
- **Untested:**
  - any physical Android phone or iPhone;
  - an Android emulator or iOS Simulator (no device connected; no SDK or Xcode here);
  - WebAPK navigation-bar and splash colors after install or update;
  - iOS 18 and iOS 26 status bars;
  - the TWA build and assetlinks verification;
  - the iPhone native shell;
  - the in-app override for a TWA.
