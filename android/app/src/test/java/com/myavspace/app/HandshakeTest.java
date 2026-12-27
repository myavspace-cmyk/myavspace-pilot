package com.myavspace.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class HandshakeTest {
    @Test
    public void verificationAfterNavigationStillOpensTheChannel() {
        Handshake h = new Handshake();
        assertFalse(h.onNavigationFinished());   // page loaded first: not verified yet
        assertTrue(h.onVerified(true));          // late verification requests the channel
        assertFalse(h.onVerified(true));         // only once
    }

    @Test
    public void navigationAfterVerificationOpensTheChannel() {
        Handshake h = new Handshake();
        assertFalse(h.onVerified(true));
        assertTrue(h.onNavigationFinished());
    }

    @Test
    public void failedVerificationNeverOpensAChannel() {
        Handshake h = new Handshake();
        assertFalse(h.onVerified(false));
        assertFalse(h.onNavigationFinished());
        assertFalse(h.onNavigationFinished());
        assertEquals(-1L, h.nextHelloDelay());
    }

    @Test
    public void eachNavigationGetsANewChannel() {
        Handshake h = new Handshake();
        h.onVerified(true);
        assertTrue(h.onNavigationFinished());
        assertTrue(h.onNavigationFinished());
    }

    @Test
    public void hellosRetryUntilTheSlowPageReplies() {
        Handshake h = new Handshake();
        h.onVerified(true);
        h.onNavigationFinished();
        assertEquals(0L, h.nextHelloDelay());    // first hello right away (page may not be listening yet)
        assertEquals(500L, h.nextHelloDelay());  // retries while it hydrates
        h.onReply();
        assertEquals(-1L, h.nextHelloDelay());   // stops once the page answered
    }

    @Test
    public void hellosAreBounded() {
        Handshake h = new Handshake();
        h.onVerified(true);
        h.onNavigationFinished();
        int sent = 0;
        while (h.nextHelloDelay() >= 0) sent++;
        assertEquals(Handshake.HELLO_DELAYS_MS.length, sent);
    }

    @Test
    public void noHelloBeforeTheChannelIsRequested() {
        assertEquals(-1L, new Handshake().nextHelloDelay());
    }
}
