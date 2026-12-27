# Phone system bars (Android and iPhone)

The app's own header and bottom menu keep the brand tokens (`--pri` / `--onpri`): MyAVSpace purple, or the active company's color. This note covers only the phone's own bars: the status bar (clock, battery) and, on Android, the system navigation bar. What a web app can set there depends on the platform.

## What the web app does now
| | Light | Dark | System |
|---|---|---|---|
| `theme-color` tags (server) | `#f4f4f6` | `#0a090f` | one tag per `prefers-color-scheme`, plus a light fallback |
| `SystemBars` (client) | keeps every tag light | keeps every tag dark | tags follow their media query; an untagged tag follows the phone |
| Manifest | `theme_color` / `background_color` light | dark | light, plus `color_scheme_dark` with the dark colors |
| iPhone status bar style | `default` (solid bar, iOS picks dark or light icons) | same | same |

`SystemBars` updates the tags live: after an in-app switch, and when the phone changes mode while System is chosen. A Light or Dark choice always wins over the phone's mode. Status-bar icons are chosen by the OS for contrast with the color: dark icons on `#f4f4f6`, light icons on `#0a090f`.

Safe areas are unchanged. There is no `viewport-fit=cover` and no `black-translucent`, so no content is drawn behind the system bars, and the bottom menu keeps its `env(safe-area-inset-bottom)` padding.

## Android (Chrome, installed app)
- **Status bar:** follows the page's `theme-color`, so it switches live. Reliable.
- **Navigation bar:** Chrome colors it from the manifest copy built into the installed app (WebAPK). This is not under the page's control:
  - Chrome reads the manifest at install, then refreshes it only when it updates the app, which can take days. A later switch in the app doesn't reach the navigation bar until then.
  - Per reports from other projects reading Chromium source, current Chrome uses `theme_color` here, and older versions used `background_color` or left the bar to the system. Behavior varies by Chrome version and phone maker.
  - Chrome does not yet read `color_scheme_dark`. It's included for when it does (crbug 383165202), so System mode on a dark phone may show a light navigation bar until then.
- **Reliable fix (native):** a Trusted Web Activity (TWA), the Play-store wrapper for an installed web app. It runs the same site in Chrome, so sign-in and cookies behave as in Chrome.
  - Bubblewrap's `twa-manifest.json` has `navigationColor` / `navigationColorDark` and `themeColor` / `themeColorDark`. The TWA switches them with the phone's dark-mode setting.
  - A draft is in `native/android-twa/twa-manifest.json`. It is not built, signed or published.
  - Limitation: a TWA follows the phone's mode, not an in-app Light or Dark override. If a user chooses Dark on a light phone, the navigation bar stays light. Only a fully custom native app could follow the in-app choice.
  - Needs JDK 17, the Android command-line tools, and a signing key. The site must serve `/.well-known/assetlinks.json` with the key's SHA-256 fingerprint, which is a production deployment. Play distribution needs a Google Play developer account (one-time fee). Side-loading the APK for testing has no fee.

## iPhone (Home Screen web app)
- **iOS 15–18:** the status bar uses `theme-color` (media-aware), so the tags above apply.
- **iOS 26:** Safari no longer uses `theme-color`. WebKit tints the status bar from the page:
  - by default, the body background (`--bg`, the appearance background);
  - when an opaque fixed or sticky element sits at the top of the screen, that element's color.
  
  The sticky brand header is such an element, so on iOS 26 the status bar can show the header's purple or company color, with light icons, in every appearance. Keeping the brand header at the top and getting an appearance-colored status bar conflict on iOS 26. The heuristic isn't documented and has open WebKit bugs (305546, 300965).
- **Mode changes while open:** iOS Home Screen apps don't pick up a phone appearance change until relaunched (WebKit 262212). System mode switches on the next launch.
- **Status-bar style** is read when the app is added to the Home Screen, so existing installs keep their old style until re-added (WebKit 260508).
- **Reliable fix (native):** a small Swift app hosting the site in a `WKWebView`. It can set the status-bar style per appearance and follow the in-app choice through a script message. Costs and risks:
  - building needs a Mac with Xcode, and App Store or TestFlight distribution needs the Apple Developer Program (annual fee);
  - `WKWebView` has its own cookie store, so users sign in again inside the app;
  - email links (sign-in, password reset) open in Safari, not the app, unless Universal Links are set up, which also need the paid account.
  
  Not prototyped here.

## Testing status
- Unit tests cover the tag colors, manifest colors and wiring.
- A headless Chrome run of the real sync code covered 17 scenarios:
  - Light, Dark and System on a light and a dark phone;
  - stale and missing tags;
  - live in-app and phone switches;
  - the brand bottom menu left unchanged.
- **Not yet tested on physical phones or emulators.** Installed-app status and navigation bars can only be verified on a device: Android with Chrome (reinstall or wait for the WebAPK update), and iPhone on iOS 18 and iOS 26 (re-add to the Home Screen).
