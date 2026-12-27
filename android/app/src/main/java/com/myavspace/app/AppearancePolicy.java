package com.myavspace.app;

import java.util.regex.Pattern;

/**
 * Appearance rules for the MyAVSpace Android app. Plain Java with no Android imports, so it is unit-tested on any JVM.
 *
 * Protocol version 1, shared with src/lib/twa-bridge.ts and tests/fixtures/twa-appearance-messages.tsv:
 *   app to page: "mavs-appearance-hello/1", and "mavs-appearance-pending/1 <mode>" when the bars don't match yet;
 *   page to app: "mavs-appearance/1 <light|dark|system> <path>".
 * Only the mode and a same-origin path without query are accepted. Sign-in, reset, invitation, unsubscribe and API
 * paths are never reopened, so a relaunch can't replay a one-time link or callback.
 */
public final class AppearancePolicy {
    public static final String HELLO = "mavs-appearance-hello/1";
    public static final String MESSAGE_PREFIX = "mavs-appearance/1";
    /** App to page: the running TWA's bars don't show this mode yet, so the page may offer an apply button. */
    public static final String PENDING_PREFIX = "mavs-appearance-pending/1";

    /** Appearance backgrounds, same as APPEARANCE_BACKGROUNDS in src/lib/appearance.ts. */
    public static final int LIGHT_BACKGROUND = 0xFFF4F4F6;
    public static final int DARK_BACKGROUND = 0xFF0A090F;

    /** Values of androidx.browser.customtabs.CustomTabsIntent.COLOR_SCHEME_SYSTEM / _LIGHT / _DARK. */
    public static final int COLOR_SCHEME_SYSTEM = 0;
    public static final int COLOR_SCHEME_LIGHT = 1;
    public static final int COLOR_SCHEME_DARK = 2;

    private static final Pattern PATH = Pattern.compile("^/(?!/)[A-Za-z0-9\\-._~%!$&'()*+,;=:@/]{0,511}$");
    private static final Pattern NO_RELAUNCH =
            Pattern.compile("^/(?:auth|login|signup|forgot-password|reset-password|mavs-admin|unsubscribe|api)(?:/.*)?$");

    private AppearancePolicy() {}

    public enum Mode {
        LIGHT("light"), DARK("dark"), SYSTEM("system");

        public final String wire;

        Mode(String wire) { this.wire = wire; }

        /** The saved or received value; null when it isn't one of the three. */
        public static Mode fromWire(String value) {
            for (Mode m : values()) if (m.wire.equals(value)) return m;
            return null;
        }
    }

    /** A validated request: a mode and a path that is safe to reopen. */
    public static final class Request {
        public final Mode mode;
        public final String path;

        Request(Mode mode, String path) { this.mode = mode; this.path = path; }
    }

    static boolean safePath(String path) {
        return path != null && PATH.matcher(path).matches() && !NO_RELAUNCH.matcher(path).matches();
    }

    /** Path to reopen: the given path when safe, otherwise the start page. Queries and fragments are never kept. */
    public static String relaunchPath(String path) {
        return safePath(path) ? path : "/";
    }

    /** Parses a page-to-app message, or returns null for anything that isn't exactly protocol version 1. */
    public static Request parse(String message) {
        if (message == null || message.length() > 600) return null;
        String[] parts = message.split(" ", -1);
        if (parts.length != 3 || !MESSAGE_PREFIX.equals(parts[0])) return null;
        Mode mode = Mode.fromWire(parts[1]);
        if (mode == null || !safePath(parts[2])) return null;
        return new Request(mode, parts[2]);
    }

    /**
     * Parses the appearance link (myavspace-app://appearance?mode=...&path=...), already URL-decoded by Android.
     * Any app or page can open that link, so it only ever picks a mode and a path on the app's own origin.
     */
    public static Request parseLink(String mode, String path) {
        Mode m = Mode.fromWire(mode);
        return m == null ? null : new Request(m, relaunchPath(path));
    }

    /** Saved mode read back from storage; anything unknown means System, like the web app's cookie. */
    public static Mode savedOrSystem(String stored) {
        Mode m = Mode.fromWire(stored);
        return m == null ? Mode.SYSTEM : m;
    }

    /** Custom Tabs color scheme for a mode: Light and Dark force one scheme, System lets Chrome follow the phone. */
    public static int colorScheme(Mode mode) {
        switch (mode) {
            case LIGHT: return COLOR_SCHEME_LIGHT;
            case DARK: return COLOR_SCHEME_DARK;
            default: return COLOR_SCHEME_SYSTEM;
        }
    }

    /** The app-to-page "pending" message for a mode. */
    public static String pendingMessage(Mode mode) {
        return PENDING_PREFIX + " " + mode.wire;
    }

    /** URL to open: always the app's own origin and a safe path. */
    public static String launchUrl(String origin, String path) {
        return origin + relaunchPath(path);
    }
}
