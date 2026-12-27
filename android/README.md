# MyAVSpace Android app (prototype): system navigation bar follows Light, Dark and System

**Status: prototype for review. Not built with the Android SDK, not signed, not published, not run on a device.**

## Why this exists
The installed web app (WebAPK) takes the navigation-bar color from the manifest copy Chrome built into it. That copy is refreshed only when Chrome updates the app, so the page can't switch the bar live (see `docs/mobile-system-bars.md`). This app opens the same site in the user's Chrome as a Trusted Web Activity (TWA) and sets the bar colors itself.

## How it works
1. **Launch.** `LauncherActivity` → `TwaController` opens the site in a TWA:
   - `setColorScheme(saved mode)`: Light, Dark, or System (Chrome follows the phone);
   - `setColorSchemeParams` with light `#f4f4f6` and dark `#0a090f` for the status bar, navigation bar and divider.
2. **In-app switch.** On Light, Dark or System in Settings, the page reports the mode over the TWA postMessage channel (Chrome 115+), using protocol version 1 in `src/lib/twa-bridge.ts`. The app saves it and reopens the same page with the new scheme.
3. **System.** The TWA is launched with `COLOR_SCHEME_SYSTEM`, so Chrome picks the light or dark params as the phone changes mode. The page sends nothing for phone changes.
4. **Brand untouched.** The app header and bottom menu are page content and keep MyAVSpace purple and company colors. The app only sets the phone's bars.

## Can a TWA switch live?
- **Messaging:** yes. Since Chrome 115, the app and page can exchange messages, so the app learns about an in-app switch immediately. Verified here for the page side only.
- **Applying new colors:** not in place. Colors are part of the launch intent, and no API changes them on a running TWA. The prototype relaunches the TWA on the same page, which is a short reload, not a seamless switch.
  - Whether Chrome applies new colors when it reuses the open TWA, or only in a fresh task, **must be verified on a device**.
  - If it reuses without applying them, the fix is in `TwaController.open()`: start a fresh task, for example with `FLAG_ACTIVITY_CLEAR_TASK` from the launcher activity. That is still a TWA, so sign-in is unchanged.
- **If no TWA relaunch works,** the smallest secure alternative is a native **WebView** app:
  - It sets the bars directly and switches live (`WindowInsetsControllerCompat.setAppearanceLightNavigationBars` plus the window's bar colors).
  - **Costs:** WebView doesn't share Chrome's sign-in, so users sign in again in the app. Email links (sign-in, reset) open in Chrome unless the app also claims those links with verified App Links and handles them safely.
  - It loses Chrome autofill and password-manager integration, and the page-to-app bridge must be restricted to the site's origin.
  - For those reasons it is documented, not built.

## Security
- **Origin check (app):** messages are used only after Chrome verifies the app may speak as the site's origin (`use_as_origin` in assetlinks). Without verification there is no channel, and the app keeps its saved mode.
- **Origin check (page):** the page answers only a hello from its own origin that carries a port. A cross-origin frame is ignored (tested).
- **Strict messages:** a single exact format. Only `light`, `dark` or `system`, plus a same-origin path (no `//`, scheme, fragment, spaces or quotes), and at most 600 characters. Both sides use the same rules and the same test vectors (`tests/fixtures/twa-appearance-messages.tsv`).
- **No secrets cross the bridge:** cookies stay in Chrome, and the app never reads them.
- **No relaunch loop:** the app relaunches only when the mode changed.
- **No link capture:** no web-URL intent filter, so email links keep opening in Chrome exactly as today.
- **No signing material in the repo.**

## Authentication and email links
- A TWA runs in the user's Chrome and shares its cookies, so a Chrome sign-in carries over and nothing in the sign-in flow changes.
- Email links open in Chrome, as they do now; afterwards the app is signed in too, because the cookies are shared.

## Decisions needed (none taken)
- **Package name:** `com.myavspace.app` is a placeholder. Confirm it before creating a signing key, because it can't change later on Play.
- **Signing key:** create one locally (free) and keep it out of the repo. With Play App Signing, Google adds a second fingerprint.
- **assetlinks.json:** publish `/.well-known/assetlinks.json` (template: `assetlinks.template.json`) with the key's SHA-256. **This is a production deployment and needs your approval.** Without it, Chrome shows the site as a Custom Tab with browser UI, and the postMessage channel stays closed.
- **Distribution:** side-loading the APK for testing is free. The Play Store needs a Google Play developer account (one-time fee; not authorized).

## Build and test (on a computer with Android tools; free)
1. Install Android Studio, or JDK 17 plus the Android command-line tools.
2. `cd android && gradle wrapper && ./gradlew testDebugUnitTest assembleDebug`. The AGP 8.7.3, androidx.browser 1.8.0 and SDK 35 versions are untested here; adjust them if the build asks.
3. Install with `adb install app/build/outputs/apk/debug/app-debug.apk`. A debug build uses the debug key, so assetlinks needs the debug key's fingerprint for the test. A staging copy of assetlinks can be used if you prefer not to touch production.

### Physical-device checks (none done yet)
1. With Chrome 115+, open the app.
   - It shows no URL bar. A URL bar means assetlinks verification failed.
   - You're already signed in if Chrome is.
2. With **Dark** selected: dark navigation bar with light buttons.
3. With **Light** selected: light navigation bar with dark buttons.
4. With **System**: switch the phone between light and dark mode while the app is open. The bar should follow, and the app should not reload.
5. In Settings, switch Light → Dark → System → Light. Each switch should reload the same page with matching bars, with no reload loop.
6. Confirm the header and bottom menu stay purple, or the company color for a company account, in all modes.
7. Open a sign-in or password-reset email link. It should work in Chrome as today, and the app should be signed in afterwards.
8. Check that safe areas are unchanged: the bottom menu stays clear of the navigation bar, in both gesture and 3-button navigation.
9. Force-stop the app with the TWA open, then switch the theme. Expected: no crash. The bar updates on the next app launch, because the channel is gone.
10. Repeat on a second phone maker (for example Samsung, alongside Pixel) and on a phone whose default browser isn't Chrome. Without TWA support, the app falls back to a Custom Tab.

## Tested so far (in the cloud workspace, without the Android SDK)
- **`AppearancePolicy` (Java):** compiled with `-Xlint:all -Werror`; its JUnit tests pass, including the shared vectors, via a minimal JUnit stand-in.
- **`TwaController`, `LauncherActivity`, `MavsApplication`:** compiled with `-Xlint:all` against stand-ins of the Android and AndroidX classes, written from the official reference signatures. This catches Java errors, not real-SDK differences.
- **Page side:** unit tests, plus headless Chrome with a real `MessageChannel`:
  - hello and reply;
  - Light, Dark and System switches;
  - no duplicate messages and no message on phone-only changes;
  - cross-origin frame ignored;
  - relaunch hello.
