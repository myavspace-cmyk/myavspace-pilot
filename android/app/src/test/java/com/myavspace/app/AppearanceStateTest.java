package com.myavspace.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import com.myavspace.app.AppearancePolicy.Mode;
import org.junit.Test;

public class AppearanceStateTest {
    /** The app launched the TWA in Light; the person then saves Dark in Settings. */
    private static AppearanceState runningLight() {
        AppearanceState s = new AppearanceState(Mode.LIGHT);
        s.onLaunched(Mode.LIGHT);
        return s;
    }

    @Test
    public void reportBeforeLinkStillReopens() {
        AppearanceState s = runningLight();
        assertTrue("report: bars don't match yet", s.onPageReport(Mode.DARK));
        assertEquals(Mode.DARK, s.saved());
        assertTrue("link after the report must still reopen", s.onAppearanceLink(Mode.DARK));
        s.onLaunched(Mode.DARK);
        assertFalse("after the reopen the page's report matches", s.onPageReport(Mode.DARK));
    }

    @Test
    public void linkBeforeReportReopensOnce() {
        AppearanceState s = runningLight();
        assertTrue(s.onAppearanceLink(Mode.DARK));
        s.onLaunched(Mode.DARK);
        assertFalse("the late report matches the launched scheme", s.onPageReport(Mode.DARK));
        assertFalse("a repeated link does nothing", s.onAppearanceLink(Mode.DARK));
    }

    @Test
    public void reportWithoutLinkAsksThePageToOfferTheButton() {
        AppearanceState s = runningLight();
        assertTrue("blocked link: bars still Light, so the page gets 'pending'", s.onPageReport(Mode.DARK));
        assertTrue("and keeps getting it until relaunched", s.onPageReport(Mode.DARK));
        assertEquals(Mode.LIGHT, s.launched());
        assertEquals(Mode.DARK, s.saved());
    }

    @Test
    public void unknownLaunchedSchemeReopens() {
        AppearanceState s = new AppearanceState(Mode.DARK);  // e.g. the app process restarted while Chrome stayed open
        assertTrue(s.onAppearanceLink(Mode.DARK));
        assertTrue(s.onPageReport(Mode.DARK));
    }

    @Test
    public void matchingReportsNeverAskForAnything() {
        for (Mode m : Mode.values()) {
            AppearanceState s = new AppearanceState(m);
            s.onLaunched(m);
            assertFalse(s.onPageReport(m));
            assertFalse(s.onAppearanceLink(m));
        }
        assertEquals(Mode.SYSTEM, new AppearanceState(null).saved());
    }
}
