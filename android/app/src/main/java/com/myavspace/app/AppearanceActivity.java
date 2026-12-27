package com.myavspace.app;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;

/**
 * Opened by the page (myavspace-app://appearance?mode=...&path=...) right after a theme save in Settings, while the
 * person's tap still counts, so Android lets Chrome start it. Being visible, it may reopen Chrome with the new
 * colors. Any page or app can open this link, so it only ever picks a mode and reopens the app's own origin at a
 * safe path without query. Nothing reopens unless the running TWA was launched with a different scheme, so repeats
 * are harmless.
 */
public final class AppearanceActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri data = getIntent().getData();
        AppearancePolicy.Request request = data == null || !"appearance".equals(data.getHost()) ? null
                : AppearancePolicy.parseLink(data.getQueryParameter("mode"), data.getQueryParameter("path"));
        TwaController twa = ((MavsApplication) getApplication()).twa();
        // Compared with the scheme the running TWA was launched with, never with the saved mode: the page's report
        // usually arrives first and has already saved the new mode.
        if (request == null || !twa.applyFromLink(request.mode)) { finish(); return; }
        twa.launch(this, request.path);  // closes this activity once Chrome has been started
    }
}
