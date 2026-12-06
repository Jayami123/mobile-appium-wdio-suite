package com.p3fixture;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.ClipDescription;
import android.os.Bundle;
import android.os.PersistableBundle;
import android.util.Log;
import android.widget.TextView;

// Test fixture, never a product APK. Since Android 10 the primary clip is readable only while the app has input
// focus, so the clip is read on every window focus gain. The log tag is P3FIX. The clip text is never logged, only
// its length. The log lines are exactly:
//   clip read=null            no primary clip
//   clip extras=null          a clip without description extras
//   clip sensitive=<true|false>
//   clip length=<n>           length of the first item's text
public class ClipReaderActivity extends Activity {
    private static final String TAG = "P3FIX";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        TextView view = new TextView(this);
        view.setText("P3 clip reader");
        setContentView(view);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            readClip();
        }
    }

    private void readClip() {
        ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        ClipData clip = clipboard.getPrimaryClip();
        if (clip == null) {
            Log.i(TAG, "clip read=null");
            return;
        }
        if (clip.getItemCount() > 0) {
            CharSequence text = clip.getItemAt(0).coerceToText(this);
            Log.i(TAG, "clip length=" + (text == null ? 0 : text.length()));
        }
        PersistableBundle extras = clip.getDescription().getExtras();
        if (extras == null) {
            Log.i(TAG, "clip extras=null");
            return;
        }
        boolean sensitive = extras.getBoolean(ClipDescription.EXTRA_IS_SENSITIVE, false);
        Log.i(TAG, "clip sensitive=" + sensitive);
    }
}
