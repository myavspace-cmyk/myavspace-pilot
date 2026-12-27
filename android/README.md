# MyAVSpace Android app (prototype): system navigation bar follows Light, Dark and System

**Status: prototype for review. Not built with the Android SDK, not signed, not published, not run on a device.**

## Why this exists
The installed web app (WebAPK) takes the navigation-bar color from the manifest copy Chrome built into it, and refreshes that copy only when Chrome updates the app. So the page can't switch the bar live (see `docs/mobile-system-bars.md`). This app opens the same site in the user's Chrome as a Trusted Web Activity (TWA) and sets the bar colors itself.

## How it works
1. **Home screen.** `LauncherActivity` (transparent) asks `TwaController` to open the start page:
   - `setColorScheme(saved mode)`;
   - `setColorSchemeParams` with light `#f4f4f6` and dark `#0a090f` for the status bar, navigation bar and divider.
   
   The launcher **stays open until Chrome has been started**, then closes. If Chrome's service doesn't connect within 4 s, it opens the site in the browser instead.
2. **In-app switch.**
   - **Mode sync:** the page keeps the app's saved mode in step over the TWA postMessage channel (Chrome 115+), protocol version 1 in `src/lib/twa-bridge.ts`. That alone fixes the colors from the **next launch**.
   - **Applying now:** right after you save a theme in Settings, while your tap still counts as user activation, the page opens `myavspace-app://appearance?mode=…&path=…`. Chrome is in front, so Android lets it start `AppearanceActivity`. That activity is visible, saves the mode and reopens the TWA on the same page with the new colors.
   - **Saved versus launched:** the app keeps two values (`AppearanceState.java`): the **saved** mode (your choice) and the **launched** scheme (the one the app asked Chrome to use when it started the running TWA, recorded only then). The launched scheme is an **assumption** about the bars, not proof: only device testing shows Chrome actually painted them. The page sends its report just before opening the link, so the report usually arrives first and has already saved the new mode. The reopen decision therefore compares with the launched scheme, never the saved mode. Either order reopens exactly once, and repeats do nothing.
   - **Fallback when Chrome blocks the link** (or the save outlasted the ~5 s activation window): whenever the page reports a mode the running TWA doesn't show, the app replies `mavs-appearance-pending/1 <mode>`. The page then shows an **Apply to navigation bar** button above the bottom menu, a plain link to the same appearance link, and tapping it is a fresh user action. The page ignores a pending message for a mode it no longer shows, and clears the button on the next switch. If nothing is tapped, the colors apply on the next launch.
3. **System.** The TWA is launched with `COLOR_SCHEME_SYSTEM`, so Chrome picks the light or dark params as the phone changes mode. The page sends nothing for phone changes.
4. **Brand untouched.** The header and bottom menu are page content and keep MyAVSpace purple and company colors.

## Android background-activity limits (why it's built this way)
- Since Android 10, an app in the background can't start activities. Since Android 14, a service bound by a visible app (Chrome binds this app's `PostMessageService`) no longer exempts it unless the binding app opts in. Chrome makes that choice, not us.
- So **page messages never start anything**: they only update the saved mode.
- Chrome is started only from one of this app's visible activities: `LauncherActivity` or `AppearanceActivity`.
- The first draft did otherwise in two places, both fixed:
  - the launcher finished before the async connection opened Chrome;
  - the app reopened Chrome from a page message, while it was in the background.

## Handshake timing
- **Order of Chrome's events:** origin verification and navigation completion can arrive in either order. The channel is requested once both have happened, and again after each later navigation (`Handshake.java`).
- **Slow page loads:** the page may not have hydrated when the first hello arrives. Two safeguards:
  - An inline script in the root layout (with the CSP nonce) queues the hello's port before React loads, and the bridge takes it over.
  - The app re-sends the hello at 0, 0.5, 1.5, 3.5 and 7.5 s until the page replies; the page answers a repeated hello on the port.

## Can a TWA switch live?
- **Mostly.** Mode sync is immediate, and the bars change through a quick reopen of the same page, which is a reload, not a seamless switch.
- **When the page can't open the app** (the save takes longer than Chrome's ~5 s user-activation window, or Chrome declines to open the link), the new colors apply on the next launch. No reload loop: the app reopens only when the mode changed.
- **Device checks still needed:**
  - Does Chrome open the app link from a TWA without a prompt?
  - Does reopening apply the new colors to the reused TWA? If not, `TwaController.open()` should start a fresh task (`FLAG_ACTIVITY_CLEAR_TASK`); that's still a TWA.
- **If neither works,** the smallest secure alternative is a native WebView app:
  - **Benefit:** it sets bars directly and switches live.
  - **Cost:** users sign in again (WebView doesn't share Chrome's cookies), and email links need verified App Links plus safe handling in the app.
  - It also loses Chrome autofill and password-manager integration.
  - Documented, not built.

## Security
- **Origin check (app):** messages are used only after Chrome verifies the app may speak as the site's origin (`use_as_origin`).
- **Origin check (page):** the early script and the bridge only accept a hello from the page's own origin that carries a port. A cross-origin frame is ignored.
- **Strict messages:** a single exact format. Mode `light`, `dark` or `system`, plus a same-origin path with **no query string**, no `//`, scheme, fragment, spaces or quotes. Both sides use the same rules and test vectors (`tests/fixtures/twa-appearance-messages.tsv`).
- **No replayed links:** sign-in, sign-up, password reset, invitation (`/mavs-admin/…`), unsubscribe and `/api` paths are never reopened; the app opens the start page instead. The home-screen launch always opens the start page.
- **App link:** `myavspace-app://appearance` can be opened by any page or app, so it only selects a mode and reopens the app's own origin at a safe path. It does nothing unless the mode changed.
- **No link capture:** custom scheme only, with no `https` intent filter, so email links keep opening in Chrome as today.
- **No secrets cross the bridge:** cookies stay in Chrome.
- **No signing material in the repo.**

## Authentication and email links
- The TWA runs in the user's Chrome and shares its cookies, so a Chrome sign-in carries over and the sign-in flow is unchanged.
- Email links open in Chrome as now. The app never reopens a sign-in, reset or invitation page.

## Decisions needed (none taken)
- **Package name:** `com.myavspace.app` is a placeholder, used in `src/lib/twa-bridge.ts` and the Gradle file. Confirm it before creating a key.
- **Signing key:** create one locally (free) and keep it out of the repo.
- **assetlinks.json:** publish `/.well-known/assetlinks.json` (template: `assetlinks.template.json`) with the key's SHA-256. **This is a production deployment and needs your approval.** Without it, there's no TWA (Chrome shows a Custom Tab with browser UI) and no message channel.
- **CI build:** `android/ci/android-build.yml.proposed` would build and test the app with the real Android SDK on GitHub's runners (free on this public repo). It is **not active**; activating it is a workflow change for separate approval (`android/ci/README.md`). Its debug build uses a throwaway key, which is fine for phase A but can't pass assetlinks verification. Phase B needs your own key.
- **Distribution:** side-loading for testing is free. The Play Store needs a developer account with a one-time fee, which is not authorized.

## Build and device-testing process
1. **Real-SDK build (needs approval to activate CI).** `android/ci/android-build.yml.proposed` builds with the real Android SDK on GitHub's runners (free here) and runs the Java tests, lint and the device-tool self-test. Activation is a draft pull request into #138's branch that runs once marked ready for review; see `android/ci/README.md`. A local alternative is `cd android && gradle wrapper && ./gradlew testDebugUnitTest assembleDebug` with JDK 17 and the Android SDK.
2. **Phase A = Custom Tab color test (no production change).** Side-load the debug APK and run `python3 android/device-test/check_bars.py run --phase A`. For each of 11 cases, the tool:
   - sets the phone's light or dark mode **and confirms the phone reports it**;
   - opens the app's appearance link;
   - **requires Chrome to be the app in front**;
   - screenshots and measures the navigation-bar pixels against `#f4f4f6` / `#0a090f`.
   
   The cases:
   - 6 fresh launches: Light, Dark and System, on a light and a dark phone;
   - 5 reopens of the open Chrome view.
   
   Logs are read from the test's start time (never cleared), any "background activity launch blocked" fails the run, and the phone's original setting is restored even after a failure. A restore that doesn't take is reported with a banner and the command to fix it, also after a crash, and the run exits 3.
   
   Without assetlinks, Chrome shows a Custom Tab, which takes the same color parameters. So phase A shows whether Chrome **paints** the requested colors at launch and on reopen, which the app's "launched" state can only assume. **It does not test** switching in MyAVSpace Settings, the page-to-app channel, the Apply fallback or full TWA behavior.
3. **Phase B = TWA test (needs the decisions below).** Your own signing key plus `assetlinks.json` gives the real TWA and message channel. Run `check_bars.py run --phase B`, then do the manual checklist below: **real Settings switching, the fallback button, sign-in and email links, safe areas**.

## Verification status

### Simulated (done here, without the Android SDK or a device)
- **Device-check tool** (`device-test/check_bars.py`): its self-test decodes PNGs (all filter types) and samples past a gesture handle. Its fake `adb` passes shell arguments to a shell exactly as `adb shell` does, which catches unquoted URLs; a negative control confirmed it. It runs the 11-case procedure and checks:
  - an honest phone passes;
  - a light bar under Dark fails;
  - the browser not in front fails;
  - a phone that ignores the mode switch fails;
  - a background-launch block during the test fails, but one from before the start is ignored;
  - an adb failure mid-run still restores the phone's setting (negative control confirmed);
  - a restore that doesn't take, an unrestorable schedule, and a crash combined with a failed restore all give the banner and exit 3 (negative control confirmed);
  - logs are never cleared.
  
  Its PNG decoder matched PIL on real Chrome screenshots. Not yet run on a phone.
- **Java logic** (`AppearancePolicy`, `Handshake`, `AppearanceState`):
  - compiled with `-Xlint:all -Werror`;
  - 19 JUnit tests pass, via a minimal JUnit stand-in: shared vectors, query stripping, protected paths, app-link parsing, handshake ordering both ways, failed verification, hello retries and their limit;
  - **report-before-link and link-before-report** both reopen exactly once; a blocked link keeps the page's "pending"; an unknown launched scheme reopens.
  - Negative control: restoring the original saved-mode comparison fails these tests.
- **Android glue** (`TwaController`, `LauncherActivity`, `AppearanceActivity`, `MavsApplication`): compiled with `-Xlint:all -Werror` against stand-ins of the Android and AndroidX classes, written from the official reference signatures. This catches Java errors, not real-SDK differences.
- **TypeScript unit tests:**
  - shared vectors;
  - the real early-capture script run in an isolated context;
  - port takeover after late hydration;
  - repeated hello;
  - the app link only after a Settings save, within the time window and with activation;
  - the pending fallback (stale messages ignored, cleared on the next switch and on close);
  - static checks: no background starts, no relaunch from messages, a cancellable timeout, no link capture.
- **Headless Chrome (real browser):**
  - a hello before hydration is answered;
  - a repeated hello is answered;
  - after a real click and a 1.5 s save, the app link opens;
  - without a tap, there's no link;
  - after a real click and a 6 s save, activation has expired and there's no link;
  - the app's pending message for the current mode offers the apply link, a stale one doesn't, and the next switch clears it;
  - a cross-origin frame is ignored.

### Device verification (none done yet)
1. **Build** with the real SDK. Fix any API or version differences the stand-ins couldn't catch.
2. **Launch** on Chrome 115+:
   - no URL bar (a URL bar means assetlinks failed);
   - signed in if Chrome is;
   - the launcher closes after Chrome opens, with no blank screen left behind.
3. **Colors:**
   - Dark: dark navigation bar with light buttons.
   - Light: light bar with dark buttons.
   - Check both gesture and 3-button navigation.
4. **System:** switch the phone's mode with the app open. The bar should follow, with no reload.
5. **In-app switch:** save Light → Dark → System → Light in Settings.
   - Each save should reopen the same page with matching bars, and **no Android prompt** to open the app.
   - No loop.
   - Check logcat for "Background activity launch blocked": there should be none.
   - Fallback: make the automatic link fail (save on a slow connection so it takes over 5 s). The **Apply to navigation bar** button should appear above the bottom menu; tapping it should reopen with matching bars, and the button shouldn't come back.
6. **Slow network:** use throttling or a weak signal. The mode should still sync (bars correct after the next launch at the latest).
7. **Sign-in safety:** switch the theme while on `/reset-password` or an `/auth/…` page. The app should reopen the start page, not the link.
8. **Brand and safe areas:** the header and bottom menu stay purple, or the company color, in every mode, and the bottom menu stays clear of the navigation bar.
9. **Email links:** sign-in and reset links work in Chrome as today, and the app is signed in afterwards.
10. **Edge cases:**
    - Force-stop the app while the TWA is open, then switch the theme: no crash, and the bar is right on the next launch.
    - A phone whose default browser isn't Chrome: falls back to a Custom Tab or the browser.
    - A second phone maker, for example Samsung alongside Pixel.
