package com.myavspace.app;

import android.app.Application;

/** Keeps one TwaController for the process, so its Custom Tabs connection survives the launcher activity. */
public final class MavsApplication extends Application {
    private TwaController twa;

    TwaController twa() {
        if (twa == null) twa = new TwaController(this, getString(R.string.app_origin));
        return twa;
    }
}
