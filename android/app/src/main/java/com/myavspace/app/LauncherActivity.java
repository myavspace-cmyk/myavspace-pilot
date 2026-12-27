package com.myavspace.app;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;

/** Home-screen entry point: hands off to TwaController and closes. Shows no UI of its own. */
public final class LauncherActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ((MavsApplication) getApplication()).twa().launch(startPath(getIntent().getData()));
        finish();
    }

    /** Only paths on the app's own origin are honored; anything else opens the start page. */
    private String startPath(Uri data) {
        Uri origin = Uri.parse(getString(R.string.app_origin));
        if (data == null || !origin.getScheme().equals(data.getScheme()) || !origin.getAuthority().equals(data.getAuthority())) return "/";
        String path = data.getEncodedPath() == null ? "/" : data.getEncodedPath();
        String query = data.getEncodedQuery();
        return query == null ? path : path + "?" + query;
    }
}
