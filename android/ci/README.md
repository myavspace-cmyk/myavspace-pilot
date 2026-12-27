# Android build in CI: activation (needs owner approval)

`android-build.yml.proposed` is **not active**. GitHub only runs workflows under `.github/workflows/`.

## What approval covers
Adding one workflow file. Specifically:
- It runs on pull requests that touch `android/`, the shared test vectors or `src/lib/twa-bridge.ts`, and on manual dispatch.
- It uses a read-only token, no secrets, no signing key, no deployment and no publishing.
- It uses GitHub-hosted runner minutes, which are free on this public repository.
- It downloads the Android SDK platform 35 and build tools 35.0.0 from Google onto the runner, and Gradle 8.9 through `gradle/actions/setup-gradle`.
- It uploads a debug APK plus the test and lint reports as a 7-day run artifact.

It does **not** cover:
- a signing key;
- `assetlinks.json` (a production deployment);
- Play Console;
- any change to the web app's CI.

## Activation steps (after approval)
1. In a new pull request, copy `android/ci/android-build.yml.proposed` to `.github/workflows/android-build.yml` unchanged.
2. Review the diff. It should be exactly that one new file.
3. The first run starts on that pull request. Expected:
   - device-check self-test passes;
   - Java unit tests pass (19);
   - `assembleDebug` and `lintDebug` succeed;
   - the APK facts step prints package `com.myavspace.app`, `targetSdkVersion:'35'` and the throwaway debug certificate.
4. If it fails, the fixes belong to #138 (AGP, SDK or API differences that the local stand-ins couldn't catch).

## Then: phone test, phase A (no production change)
Download the `myavspace-android-debug` artifact from the run. Then, on a phone with USB debugging and Chrome 115+:
```
adb install app-debug.apk
python3 android/device-test/check_bars.py run --phase A --out bar-check-A
```
Without `assetlinks.json`, Chrome opens a Custom Tab (with a URL bar) instead of a TWA. The navigation-bar colors are passed the same way, so phase A answers the open question directly: **does Chrome actually paint the requested bar colors, at launch and when the app reopens it?** The page-to-app message channel needs verified ownership, so it's tested only in phase B.

## Phase B (needs more decisions)
- Confirm the package name.
- Create your own signing key (kept off the repo).
- Approve publishing `/.well-known/assetlinks.json` (production).
- Build with that key and repeat `check_bars.py run --phase B`.
- Then do the manual checklist in `android/README.md`: Settings switches, fallback button, sign-in and email links, safe areas.
