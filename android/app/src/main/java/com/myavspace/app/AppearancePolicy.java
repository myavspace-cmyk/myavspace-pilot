package com.myavspace.app;

import java.util.regex.Pattern;

/**
 * Appearance rules for the MyAVSpace Android app. Plain Java with no Android imports, so it is unit-tested on any JVM.
 *
 * Protocol version 1, shared with src/lib/twa-bridge.ts and tests/fixtures/twa-appearance-messages.tsv:
 *   app to page: "mavs-appearance-hello/1"; page to app: "mavs-appearance/1 <light|dark|system> <path>".
 * Only the mode and a same-origin path are accepted; anything else is ignored.
 */
public final class AppearancePolicy {
    public static final String HELLO = "mavs-appearance-hello/1";
    public static final String MESSAGE_PREFIX = "mavs-appearance/1";

    /** Appearance backgrounds, same as APPEARANCE_BACKGROUNDS in src/lib/appearance.ts. */
    public static final int LIGHT_BACKGROUND = 0xFFF4F4F6;
    public static final int DARK_BACKGROUND = 0xFF0A090F;

    /** Values of androidx.browser.customtabs.CustomTabsIntent.COLOR_SCHEME_SYSTEM / _LIGHT / _DARK. */
    public static final int COLOR_SCHEME_SYSTEM = 0;
    public static final int COLOR_SCHEME_LIGHT = 1;
    public static final int COLOR_SCHEME_DARK = 2;

    private static final Pattern PATH = Pattern.compile("^/(?!/)[A-Za-z0-9\\-._~%!$&'()*+,;=:@/?]{0,511}$");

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

    /** A validated page-to-app message. */
    public static final class Request {
        public final Mode mode;
        public final String path;

        Request(Mode mode, String path) { this.mode = mode; this.path = path; }
    }

    /** Parses a page-to-app message, or returns null for anything that isn't exactly protocol version 1. */
    public static Request parse(String message) {
        if (message == null || message.length() > 600) return null;
        String[] parts = message.split(" ", -1);
        if (parts.length != 3 || !MESSAGE_PREFIX.equals(parts[0])) return null;
        Mode mode = Mode.fromWire(parts[1]);
        if (mode == null || !PATH.matcher(parts[2]).matches()) return null;
        return new Request(mode, parts[2]);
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

    /** A relaunch is needed only when the mode actually changed, so a reply on every page load can't loop. */
    public static boolean needsRelaunch(Mode saved, Mode requested) {
        return requested != null && saved != requested;
    }

    /** URL to open: always the app's own origin; an invalid path falls back to the start page. */
    public static String launchUrl(String origin, String path) {
        return origin + (path != null && PATH.matcher(path).matches() ? path : "/");
    }
}
