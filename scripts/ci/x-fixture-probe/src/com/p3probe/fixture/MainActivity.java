package com.p3probe.fixture;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Bundle;
import android.os.PersistableBundle;
import android.util.Log;
import android.widget.TextView;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

// TEMPORARY phase 0 probe fixture. Writes a sentinel file, then sets and reads back a clip marked sensitive.
// Since Android 10 the primary clip is readable only while the app has input focus, so the clip is set and read
// once, on the first focused window callback, not in onCreate.
public class MainActivity extends Activity {
    private static final String TAG = "P3FIX";
    private boolean clipProbed = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        writeSentinel();

        TextView view = new TextView(this);
        view.setText("P3 probe fixture");
        setContentView(view);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && !clipProbed) {
            clipProbed = true;
            probeClip();
        }
    }

    private void probeClip() {
        ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        ClipData clip = ClipData.newPlainText("p3", "P3-CLIP");
        PersistableBundle extras = new PersistableBundle();
        extras.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
        clip.getDescription().setExtras(extras);
        clipboard.setPrimaryClip(clip);

        ClipData read = clipboard.getPrimaryClip();
        if (read == null) {
            Log.i(TAG, "clip read=null");
            return;
        }
        PersistableBundle readExtras = read.getDescription().getExtras();
        if (readExtras == null) {
            Log.i(TAG, "clip extras=null");
            return;
        }
        boolean sensitive = readExtras.getBoolean(ClipDescription.EXTRA_IS_SENSITIVE, false);
        Log.i(TAG, "clip sensitive=" + sensitive);
    }

    private void writeSentinel() {
        File file = new File(getFilesDir(), "sentinel.txt");
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write("P3-SENTINEL".getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            Log.e(TAG, "sentinel write failed: " + e.getClass().getSimpleName());
        }
    }
}
