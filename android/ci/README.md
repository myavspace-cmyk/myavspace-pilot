# Android build in CI: activation (needs owner approval)

`android-build.yml.proposed` is **not active**. GitHub only runs workflows under `.github/workflows/`.

## What approval covers
Adding one workflow file. Specifically:
- **When it runs:** on pull requests that touch `android/`, the shared test vectors, `src/lib/twa-bridge.ts` or the workflow itself, and only once the pull request is **out of draft**. It can also be started manually once the file is on the default branch.
- **What it may do:** read-only token, no secrets, no signing key, no deployment, no publishing, no shared cache. Runner minutes are free on this public repository.
- **What it downloads:** Android SDK platform 35 and build tools 35.0.0 from Google onto the runner, and Gradle 8.9 through `gradle/actions/setup-gradle`.
- **What it keeps:** a debug APK plus the test and lint reports, as a 7-day run artifact.

It does **not** cover:
- a signing key;
- `assetlinks.json` (a production deployment);
- Play Console;
- merging #138;
- any change to the web app's CI.

## The activation pull request
- **Shape:** it adds `.github/workflows/android-build.yml`, an unchanged copy of the proposal (a unit test enforces byte-for-byte equality), and nothing else.
- **Base:** its base is **#138's branch** (`claude/android-twa-system-bars`), not `main`. The Android code exists only there until #138 is merged, so the workflow runs against #138's Android code.
- **Draft gate:** it is opened as a **draft**, so the job is skipped. The run starts when the owner marks it **Ready for review**.
- **Merging it:** that would put the workflow into #138's branch, and merging #138 later would bring it to `main`. Both are separate approvals.

### Expected first run
- the device-check self-test passes;
- 19 Java unit tests pass;
- `assembleDebug` and `lintDebug` succeed;
- the APK facts show package `com.myavspace.app`, `targetSdkVersion:'35'` and the runner's throwaway debug certificate.

If anything fails, the fixes go to #138: these are differences from the real SDK that the local stand-ins couldn't catch.

## Then: phone test, phase A = Custom Tab color test (no production change)
Download the `myavspace-android-debug` artifact. Then, on a phone with USB debugging and Chrome 115+:
```
adb install app-debug.apk
python3 android/device-test/check_bars.py run --phase A --out bar-check-A
```
- **Why a Custom Tab:** without `assetlinks.json`, Chrome opens a Custom Tab (with a URL bar), which takes the same navigation-bar color parameters.
- **What phase A shows:** whether Chrome actually **paints** the requested colors, at launch and when the app reopens it.
- **When a case passes:** only if the phone reported the requested light or dark mode, Chrome was the app in front, and the measured bar color matched.
- **Logs and phone settings:** logs are read from the test's start, never cleared, and the phone's original setting is restored, even after a failure. **If the restore doesn't take**, a banner prints the exact command to fix it (`adb shell cmd uimode night …`), also after a crash, and the run exits **3** even if every case passed. A setting adb can't reproduce, such as a dark-theme schedule, counts as not restored.
- **What it does not test:** switching in MyAVSpace Settings, the page-to-app channel, the "Apply to navigation bar" fallback or full TWA behavior.

## Phase B = TWA test (needs more decisions)
- **Before it:** confirm the package name, create your own signing key (kept off the repo), and approve publishing `/.well-known/assetlinks.json` (production).
- **Run:** build with that key, then `check_bars.py run --phase B`.
- **Manual checklist** (`android/README.md`): real Settings switching, the fallback button, sign-in and email links, safe areas.
