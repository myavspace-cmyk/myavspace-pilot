package com.myavspace.app;

/**
 * Ordering rules for the postMessage handshake. Plain Java, unit-tested.
 *
 * Chrome reports origin verification and navigation completion asynchronously and in either order, and the page may
 * not have loaded its listener when the first hello arrives. So:
 *  - the channel is requested once both have happened (whichever comes last), and again after each later navigation;
 *  - the hello is re-sent on a short back-off until the page replies, then stops.
 */
final class Handshake {
    /** Delays (ms) before each hello after the channel is ready; the page replies to the first one it sees. */
    static final long[] HELLO_DELAYS_MS = {0, 500, 1500, 3500, 7500};

    private boolean verified;
    private boolean navigated;
    private boolean requested;
    private boolean replied;
    private int hellos;

    /** Origin verification finished. Returns true if the channel should be requested now. */
    boolean onVerified(boolean result) {
        verified = result;
        return maybeRequest();
    }

    /** A navigation finished. A new page needs a new channel. Returns true if it should be requested now. */
    boolean onNavigationFinished() {
        navigated = true;
        requested = false;
        replied = false;
        hellos = 0;
        return maybeRequest();
    }

    private boolean maybeRequest() {
        if (!verified || !navigated || requested) return false;
        requested = true;
        return true;
    }

    /** The page replied with a valid message. */
    void onReply() { replied = true; }

    /** Delay before the next hello, or -1 when the page already replied or the retries are used up. */
    long nextHelloDelay() {
        if (replied || !requested || hellos >= HELLO_DELAYS_MS.length) return -1;
        return HELLO_DELAYS_MS[hellos++];
    }
}
