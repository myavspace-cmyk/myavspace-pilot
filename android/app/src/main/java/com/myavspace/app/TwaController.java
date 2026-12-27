package com.myavspace.app;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsCallback;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.browser.customtabs.CustomTabsService;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;
import java.lang.ref.WeakReference;

/**
 * Opens MyAVSpace in a Trusted Web Activity (the user's Chrome, full screen) with system-bar colors for the saved
 * Light / Dark / System mode.
 *
 * Android blocks activity starts from a background app (Android 10+; since Android 14 a service bound by a visible
 * app no longer exempts it by default), so Chrome is only ever opened from one of this app's visible activities:
 * LauncherActivity (home screen) or AppearanceActivity (opened by the page right after a theme save). That activity
 * stays open until the Trusted Web Activity has been started, then closes. Page messages only update the saved mode;
 * they never start anything.
 *
 * The Custom Tabs connection lives on the application context. Callbacks arrive on a binder thread and are moved to
 * the main thread. Messages are validated by AppearancePolicy; ordering rules are in Handshake.
 */
final class TwaController {
    private static final String PREFS = "appearance";
    private static final String KEY_MODE = "mode";
    /** If Chrome's service doesn't connect in time, open the site in the browser instead of waiting forever. */
    static final long CONNECT_TIMEOUT_MS = 4000;

    private final Context app;
    private final Uri origin;
    private final SharedPreferences prefs;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Handshake handshake = new Handshake();
    private final AppearanceState state;
    private CustomTabsSession session;
    private boolean binding;
    private WeakReference<Activity> waiting = new WeakReference<>(null);
    private String pendingPath = "/";
    private final Runnable timeout = this::connectTimedOut;  // one instance, so removeCallbacks can cancel it

    TwaController(Context context, String origin) {
        this.app = context.getApplicationContext();
        this.origin = Uri.parse(origin);
        this.prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        this.state = new AppearanceState(AppearancePolicy.savedOrSystem(prefs.getString(KEY_MODE, null)));
    }

    private void persist() {
        prefs.edit().putString(KEY_MODE, state.saved().wire).apply();
    }

    /**
     * The appearance link arrived (AppearanceActivity). Saves the mode and returns true if the running TWA was
     * launched with a different scheme, so it must be reopened. Compares with the launched scheme, not the saved one,
     * so a page report that arrived first can't make this look unchanged.
     */
    boolean applyFromLink(AppearancePolicy.Mode mode) {
        boolean reopen = state.onAppearanceLink(mode);
        persist();
        return reopen;
    }

    /** Opens the site from a visible activity, which this closes once Chrome has been started. */
    void launch(Activity from, String path) {
        pendingPath = AppearancePolicy.relaunchPath(path);
        if (session != null) { open(from, pendingPath); from.finish(); return; }
        Activity previous = takeWaiting();
        if (previous != null && previous != from) previous.finish();  // only the newest request waits
        waiting = new WeakReference<>(from);
        main.removeCallbacks(timeout);
        main.postDelayed(timeout, CONNECT_TIMEOUT_MS);
        if (binding) return;  // already connecting; the waiting activity is used when it's ready
        String browser = CustomTabsClient.getPackageName(app, null);
        binding = browser != null && CustomTabsClient.bindCustomTabsService(app, browser, connection);
        if (!binding) { main.removeCallbacks(timeout); fallback(); }
    }

    private void connectTimedOut() {
        if (session == null) fallback();
    }

    /** No Custom Tabs browser, or it didn't connect in time: open the site in a browser (no bar colors). */
    private void fallback() {
        Activity a = takeWaiting();
        if (a == null) return;
        a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(AppearancePolicy.launchUrl(origin.toString(), pendingPath))));
        a.finish();
    }

    /** The activity still waiting to start Chrome, if it is still on screen. Each wait is used once. */
    private Activity takeWaiting() {
        Activity a = waiting.get();
        waiting = new WeakReference<>(null);
        return a == null || a.isFinishing() || a.isDestroyed() ? null : a;
    }

    private final CustomTabsServiceConnection connection = new CustomTabsServiceConnection() {
        @Override
        public void onCustomTabsServiceConnected(ComponentName name, CustomTabsClient client) {
            main.post(() -> {
                binding = false;
                client.warmup(0L);  // the postMessage guide requires warmup before validation
                session = client.newSession(callback);
                if (session == null) { fallback(); return; }
                // Lets the app speak as the site's origin; needs the use_as_origin statement in assetlinks.json.
                session.validateRelationship(CustomTabsService.RELATION_USE_AS_ORIGIN, origin, null);
                main.removeCallbacks(timeout);
                Activity a = takeWaiting();
                if (a != null) { open(a, pendingPath); a.finish(); }
                // If the activity is gone, nothing is started from the background; the next tap opens the app.
            });
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            main.post(() -> { session = null; binding = false; });
        }
    };

    private void requestChannel() {
        if (session != null) session.requestPostMessageChannel(origin, origin, new Bundle());
    }

    private void sendHellos() {
        long delay = handshake.nextHelloDelay();
        if (delay < 0) return;
        main.postDelayed(() -> {
            if (session != null) session.postMessage(AppearancePolicy.HELLO, null);
            sendHellos();
        }, delay);
    }

    private final CustomTabsCallback callback = new CustomTabsCallback() {
        @Override
        public void onRelationshipValidationResult(int relation, Uri requestedOrigin, boolean result, Bundle extras) {
            if (relation != CustomTabsService.RELATION_USE_AS_ORIGIN || !origin.equals(requestedOrigin)) return;
            main.post(() -> { if (handshake.onVerified(result)) requestChannel(); });
        }

        @Override
        public void onNavigationEvent(int navigationEvent, Bundle extras) {
            if (navigationEvent != NAVIGATION_FINISHED) return;
            main.post(() -> { if (handshake.onNavigationFinished()) requestChannel(); });
        }

        @Override
        public void onMessageChannelReady(Bundle extras) {
            main.post(TwaController.this::sendHellos);
        }

        @Override
        public void onPostMessage(String message, Bundle extras) {
            AppearancePolicy.Request request = AppearancePolicy.parse(message);
            if (request == null) return;
            main.post(() -> {
                handshake.onReply();
                // Keep the saved mode in step with the page, for the next launch. Never start anything from here.
                boolean mismatch = state.onPageReport(request.mode);
                persist();
                // The bars don't show this mode yet (for example Chrome blocked the appearance link): let the page
                // offer an apply button, which the person can tap.
                if (mismatch && session != null) session.postMessage(AppearancePolicy.pendingMessage(request.mode), null);
            });
        }
    };

    private static CustomTabColorSchemeParams bars(int background) {
        return new CustomTabColorSchemeParams.Builder()
                .setToolbarColor(background)            // status bar
                .setNavigationBarColor(background)
                .setNavigationBarDividerColor(background)
                .build();
    }

    /** Starts the Trusted Web Activity from a visible activity of this app. */
    private void open(Activity from, String path) {
        AppearancePolicy.Mode mode = state.saved();
        Intent intent = new TrustedWebActivityIntentBuilder(Uri.parse(AppearancePolicy.launchUrl(origin.toString(), path)))
                .setColorScheme(AppearancePolicy.colorScheme(mode))
                .setDefaultColorSchemeParams(bars(AppearancePolicy.LIGHT_BACKGROUND))
                .setColorSchemeParams(CustomTabsIntent.COLOR_SCHEME_LIGHT, bars(AppearancePolicy.LIGHT_BACKGROUND))
                .setColorSchemeParams(CustomTabsIntent.COLOR_SCHEME_DARK, bars(AppearancePolicy.DARK_BACKGROUND))
                .build(session)
                .getIntent();
        // Whether Chrome applies new colors to an already open Trusted Web Activity or needs a fresh task is a
        // physical-device check (android/README.md).
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        from.startActivity(intent);
        state.onLaunched(mode);  // a launch assumption: that Chrome painted these bars is a device check
    }
}
