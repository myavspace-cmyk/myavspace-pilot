package com.myavspace.app;

/**
 * Saved appearance versus the color scheme the app launched the running Trusted Web Activity with. Plain Java,
 * unit-tested.
 *
 * The page reports its mode over postMessage and, right after a Settings save, also opens the appearance link.
 * Those two can arrive in either order. A report must never make the link look like "nothing changed", so reopen
 * decisions compare against the launched scheme, which only changes when the app actually starts the TWA.
 *
 * LAUNCH ASSUMPTION: "launched" records the scheme the app asked Chrome to use. It does not prove that Chrome painted
 * those navigation-bar colors; only device testing (android/device-test/) confirms that.
 */
final class AppearanceState {
    private AppearancePolicy.Mode saved;
    /** Scheme requested when this process last started the TWA; null until it has started one (unknown, so reopen). */
    private AppearancePolicy.Mode launched;

    AppearanceState(AppearancePolicy.Mode saved) {
        this.saved = saved == null ? AppearancePolicy.Mode.SYSTEM : saved;
    }

    AppearancePolicy.Mode saved() { return saved; }

    AppearancePolicy.Mode launched() { return launched; }

    /** The page reported the mode it shows. Returns true if the TWA wasn't launched with that scheme. */
    boolean onPageReport(AppearancePolicy.Mode mode) {
        saved = mode;
        return launched != mode;
    }

    /** The appearance link arrived. Returns true if the TWA must be reopened with the mode's scheme. */
    boolean onAppearanceLink(AppearancePolicy.Mode mode) {
        saved = mode;
        return launched != mode;
    }

    /** The app started the TWA requesting this scheme (see LAUNCH ASSUMPTION above). */
    void onLaunched(AppearancePolicy.Mode mode) {
        launched = mode;
    }
}
