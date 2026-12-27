package com.myavspace.app;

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

/**
 * Opens MyAVSpace in a Trusted Web Activity (the user's Chrome, full screen) with system-bar colors for the saved
 * Light / Dark / System mode, and relaunches it when the page reports an in-app switch (postMessage, Chrome 115+).
 *
 * Holds the Custom Tabs connection on the application context, so it outlives the short-lived launcher activity.
 * Callbacks arrive on a binder thread and are moved to the main thread. Messages are validated by AppearancePolicy;
 * nothing but the mode and a same-origin path is read from the page.
 */
final class TwaController {
    private static final String PREFS = "appearance";
    private static final String KEY_MODE = "mode";

    private final Context app;
    private final Uri origin;
    private final SharedPreferences prefs;
    private final Handler main = new Handler(Looper.getMainLooper());
    private CustomTabsSession session;
    private boolean originVerified;
    private boolean binding;
    private String pendingPath = "/";

    TwaController(Context context, String origin) {
        this.app = context.getApplicationContext();
        this.origin = Uri.parse(origin);
        this.prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    AppearancePolicy.Mode savedMode() {
        return AppearancePolicy.savedOrSystem(prefs.getString(KEY_MODE, null));
    }

    /** Opens the site at a same-origin path (anything else opens the start page). */
    void launch(String path) {
        pendingPath = path;
        if (session != null) { open(path); return; }
        if (binding) return;  // connection in progress; it opens pendingPath when ready
        String browser = CustomTabsClient.getPackageName(app, null);
        if (browser == null) { openInBrowser(path); return; }
        binding = CustomTabsClient.bindCustomTabsService(app, browser, connection);
        if (!binding) openInBrowser(path);
    }

    private final CustomTabsServiceConnection connection = new CustomTabsServiceConnection() {
        @Override
        public void onCustomTabsServiceConnected(ComponentName name, CustomTabsClient client) {
            binding = false;
            client.warmup(0L);  // the postMessage guide requires warmup before validation
            session = client.newSession(callback);
            if (session == null) { openInBrowser(pendingPath); return; }
            // Lets the app speak as the site's origin; requires the use_as_origin statement in assetlinks.json.
            session.validateRelationship(CustomTabsService.RELATION_USE_AS_ORIGIN, origin, null);
            open(pendingPath);
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            session = null;
            originVerified = false;
            binding = false;
        }
    };

    private final CustomTabsCallback callback = new CustomTabsCallback() {
        @Override
        public void onRelationshipValidationResult(int relation, Uri requestedOrigin, boolean result, Bundle extras) {
            if (relation == CustomTabsService.RELATION_USE_AS_ORIGIN && origin.equals(requestedOrigin)) originVerified = result;
        }

        @Override
        public void onNavigationEvent(int navigationEvent, Bundle extras) {
            // Without a verified origin there is no channel, and the app simply keeps its saved mode.
            if (navigationEvent == NAVIGATION_FINISHED && originVerified && session != null) {
                session.requestPostMessageChannel(origin, origin, new Bundle());
            }
        }

        @Override
        public void onMessageChannelReady(Bundle extras) {
            if (session != null) session.postMessage(AppearancePolicy.HELLO, null);
        }

        @Override
        public void onPostMessage(String message, Bundle extras) {
            AppearancePolicy.Request request = AppearancePolicy.parse(message);
            if (request == null) return;
            main.post(() -> {
                if (!AppearancePolicy.needsRelaunch(savedMode(), request.mode)) return;
                prefs.edit().putString(KEY_MODE, request.mode.wire).apply();
                open(request.path);  // same page, new colors (device check: Chrome must apply them on relaunch)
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

    private void open(String path) {
        if (session == null) { launch(path); return; }
        AppearancePolicy.Mode mode = savedMode();
        Intent intent = new TrustedWebActivityIntentBuilder(Uri.parse(AppearancePolicy.launchUrl(origin.toString(), path)))
                .setColorScheme(AppearancePolicy.colorScheme(mode))
                .setDefaultColorSchemeParams(bars(AppearancePolicy.LIGHT_BACKGROUND))
                .setColorSchemeParams(CustomTabsIntent.COLOR_SCHEME_LIGHT, bars(AppearancePolicy.LIGHT_BACKGROUND))
                .setColorSchemeParams(CustomTabsIntent.COLOR_SCHEME_DARK, bars(AppearancePolicy.DARK_BACKGROUND))
                .build(session)
                .getIntent();
        // Started from the application context, so it needs its own task. Whether Chrome applies new colors to an
        // already open Trusted Web Activity or needs a fresh task is the key physical-device check (android/README.md).
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        app.startActivity(intent);
    }

    /** No Custom Tabs browser: open the site in whatever browser handles it (no system-bar control). */
    private void openInBrowser(String path) {
        Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(AppearancePolicy.launchUrl(origin.toString(), path)));
        view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        app.startActivity(view);
    }
}
