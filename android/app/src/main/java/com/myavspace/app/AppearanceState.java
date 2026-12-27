package com.myavspace.app;

/**
 * Saved appearance versus the color scheme actually applied to the running Trusted Web Activity. Plain Java,
 * unit-tested.
 *
 * The page reports its mode over postMessage and, right after a Settings save, also opens the appearance link.
 * Those two can arrive in either order. A report must never make the link look like "nothing changed", so reopen
 * decisions compare against the applied scheme, which only changes when the app actually starts the TWA.
 */
final class AppearanceState {
    private AppearancePolicy.Mode saved;
    /** Scheme the running TWA was started with; null until this process has started one (unknown, so reopen). */
    private AppearancePolicy.Mode applied;

    AppearanceState(AppearancePolicy.Mode saved) {
        this.saved = saved == null ? AppearancePolicy.Mode.SYSTEM : saved;
    }

    AppearancePolicy.Mode saved() { return saved; }

    AppearancePolicy.Mode applied() { return applied; }

    /** The page reported the mode it shows. Returns true if the running TWA's bars don't match it yet. */
    boolean onPageReport(AppearancePolicy.Mode mode) {
        saved = mode;
        return applied != mode;
    }

    /** The appearance link arrived. Returns true if the TWA must be reopened to apply the mode. */
    boolean onAppearanceLink(AppearancePolicy.Mode mode) {
        saved = mode;
        return applied != mode;
    }

    /** The app started the TWA with this scheme. */
    void onLaunched(AppearancePolicy.Mode mode) {
        applied = mode;
    }
}
