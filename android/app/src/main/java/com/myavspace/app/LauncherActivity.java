package com.myavspace.app;

import android.app.Activity;
import android.os.Bundle;

/**
 * Home-screen entry point. Stays open (transparent) until TwaController has started Chrome, because Android doesn't
 * let a background app start activities. It always opens the start page, so no link or callback is replayed.
 */
public final class LauncherActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ((MavsApplication) getApplication()).twa().launch(this, "/");
    }
}
