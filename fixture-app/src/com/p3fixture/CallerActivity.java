package com.p3fixture;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;

// Test fixture, never a product APK. A caller for the exported preview activity of Artefact (lane 4, P3-AF-INTENT-001).
// It runs as its own uid, so the intents it sends are not root intents. The probe starts it with the unprivileged shell:
//   am start -n <control>/com.p3fixture.CallerActivity --es mode view|send --es uri <uri>
// and it sends one intent to Artefact's exported QuickPreviewActivity, then finishes. The package name below is the
// applicationId of the pinned Artefact release (android/app/build.gradle.kts applicationId, no debug suffix).
// The log tag is P3FIX. The log lines are exactly:
//   caller sent action=<VIEW|SEND> scheme=<scheme>    the intent was started
//   caller error=<exception class>                      startActivity refused (for example FileUriExposedException)
// The uri itself is never logged: only its scheme.
public class CallerActivity extends Activity {
    private static final String TAG = "P3FIX";
    private static final String ARTEFACT_PACKAGE = "com.chethan616.clearpdf";
    private static final String PREVIEW_CLASS = "com.chethan616.clearpdf.preview.QuickPreviewActivity";
    private static final String MAIN_CLASS = "com.chethan616.clearpdf.MainActivity";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent source = getIntent();
        String mode = source.getStringExtra("mode");
        String text = source.getStringExtra("uri");
        Uri uri = text == null ? null : Uri.parse(text);
        String scheme = uri == null || uri.getScheme() == null ? "none" : uri.getScheme();
        String mime = source.getStringExtra("mime");
        if (mime == null) mime = "application/pdf";
        // component: "preview" (QuickPreviewActivity, the default) or "main" (MainActivity, the Open with entry)
        String component = source.getStringExtra("component");
        Intent intent;
        if ("send".equals(mode)) {
            intent = new Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri);
        } else {
            intent = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime);
        }
        String cls = "main".equals(component) ? MAIN_CLASS : PREVIEW_CLASS;
        intent.setComponent(new ComponentName(ARTEFACT_PACKAGE, cls));
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        String action = "send".equals(mode) ? "SEND" : "VIEW";
        try {
            startActivity(intent);
            Log.i(TAG, "caller sent action=" + action + " scheme=" + scheme);
        } catch (Exception e) {
            Log.i(TAG, "caller error=" + e.getClass().getName());
        }
        finish();
    }
}
