package com.myavspace.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.List;
import org.junit.Test;

public class AppearancePolicyTest {
    /** Shared with the TypeScript tests, so both sides of the bridge accept and reject exactly the same messages. */
    static Path vectors() {
        for (String p : new String[] {"../../tests/fixtures/twa-appearance-messages.tsv", "tests/fixtures/twa-appearance-messages.tsv"}) {
            Path path = Paths.get(p);
            if (Files.exists(path)) return path;
        }
        throw new IllegalStateException("shared vectors not found");
    }

    @Test
    public void sharedVectors() throws IOException {
        List<String> lines = Files.readAllLines(vectors(), StandardCharsets.UTF_8);
        int checked = 0;
        for (String line : lines) {
            if (line.startsWith("#")) continue;
            int tab = line.lastIndexOf('\t');
            if (tab < 0) continue;
            String message = line.substring(0, tab), expected = line.substring(tab + 1);
            AppearancePolicy.Request r = AppearancePolicy.parse(message);
            if (expected.equals("REJECT")) {
                assertNull(message, r);
            } else {
                assertNotNull(message, r);
                assertEquals(message, expected, r.mode.wire + " " + r.path);
            }
            checked++;
        }
        assertTrue("vectors read", checked >= 15);
    }

    @Test
    public void colorSchemes() {
        assertEquals(AppearancePolicy.COLOR_SCHEME_LIGHT, AppearancePolicy.colorScheme(AppearancePolicy.Mode.LIGHT));
        assertEquals(AppearancePolicy.COLOR_SCHEME_DARK, AppearancePolicy.colorScheme(AppearancePolicy.Mode.DARK));
        assertEquals(AppearancePolicy.COLOR_SCHEME_SYSTEM, AppearancePolicy.colorScheme(AppearancePolicy.Mode.SYSTEM));
        assertEquals(0xFFF4F4F6, AppearancePolicy.LIGHT_BACKGROUND);
        assertEquals(0xFF0A090F, AppearancePolicy.DARK_BACKGROUND);
    }

    @Test
    public void relaunchOnlyOnChange() {
        for (AppearancePolicy.Mode saved : AppearancePolicy.Mode.values()) {
            for (AppearancePolicy.Mode requested : AppearancePolicy.Mode.values()) {
                assertEquals(saved != requested, AppearancePolicy.needsRelaunch(saved, requested));
            }
            assertFalse(AppearancePolicy.needsRelaunch(saved, null));
        }
    }

    @Test
    public void savedValues() {
        assertEquals(AppearancePolicy.Mode.DARK, AppearancePolicy.savedOrSystem("dark"));
        assertEquals(AppearancePolicy.Mode.LIGHT, AppearancePolicy.savedOrSystem("light"));
        assertEquals(AppearancePolicy.Mode.SYSTEM, AppearancePolicy.savedOrSystem(null));
        assertEquals(AppearancePolicy.Mode.SYSTEM, AppearancePolicy.savedOrSystem("DARK"));
    }

    @Test
    public void launchStaysOnTheAppOrigin() {
        String o = "https://myavspace-pilot.vercel.app";
        assertEquals(o + "/settings", AppearancePolicy.launchUrl(o, "/settings"));
        assertEquals(o + "/", AppearancePolicy.launchUrl(o, "//evil.example/"));
        assertEquals(o + "/", AppearancePolicy.launchUrl(o, "https://evil.example/"));
        assertEquals(o + "/", AppearancePolicy.launchUrl(o, null));
    }

    /** Relaunch never forwards a query (it can hold tokens) and never reopens sign-in or one-time-link pages. */
    @Test
    public void relaunchDropsQueriesAndAuthPages() {
        assertEquals("/", AppearancePolicy.relaunchPath("/settings?msg=Theme+saved."));
        assertEquals("/", AppearancePolicy.relaunchPath("/auth/callback?code=abc"));
        for (String p : new String[] {"/auth", "/auth/callback", "/login", "/signup", "/forgot-password", "/reset-password",
                "/mavs-admin/accept", "/mavs-admin/login", "/unsubscribe", "/api/unsubscribe"}) {
            assertEquals(p, "/", AppearancePolicy.relaunchPath(p));
        }
        assertEquals("/authors", AppearancePolicy.relaunchPath("/authors"));
        assertEquals("/settings", AppearancePolicy.relaunchPath("/settings"));
    }

    @Test
    public void appearanceLink() {
        AppearancePolicy.Request r = AppearancePolicy.parseLink("dark", "/settings");
        assertEquals(AppearancePolicy.Mode.DARK, r.mode);
        assertEquals("/settings", r.path);
        assertEquals("/", AppearancePolicy.parseLink("light", "/reset-password").path);
        assertEquals("/", AppearancePolicy.parseLink("system", "https://evil.example").path);
        assertEquals("/", AppearancePolicy.parseLink("system", null).path);
        assertNull("bad mode", AppearancePolicy.parseLink("sepia", "/"));
        assertNull("no mode", AppearancePolicy.parseLink(null, "/"));
    }
}
