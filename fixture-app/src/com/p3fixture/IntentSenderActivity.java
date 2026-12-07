package com.p3fixture;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.os.Bundle;
import android.os.Process;
import android.util.Log;

// Test fixture, never a product APK. An exported activity that sends one configured intent, then finishes, and logs the
// outcome with tag P3FIX. It runs as its own uid, so a receiver or activity the target app does not export refuses it,
// which is what the intent cases measure. The shell that starts this activity is not the sender of the broadcast.
//
// Extras (strings, read with getStringExtra; the activity is started with am start -n <pkg>/com.p3fixture.IntentSenderActivity):
//   p3.kind     "broadcast" (sendBroadcast) or "activity" (startActivity)
//   p3.class    the target component, full class name, for example app.opentodo.PushReceiver
//   p3.package  the target package
//   p3.action   the intent action (optional)
//   p3.key      one string extra name (optional), for example "token"
//   p3.value    its value (optional). Only its length is logged, never the value.
//
// "sent" means the call returned. It does not mean the target ran: delivery is read from the target's own logs and
// from dumpsys by the probe.
public class IntentSenderActivity extends Activity {
    private static final String TAG = "P3FIX";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent in = getIntent();
        String kind = in.getStringExtra("p3.kind");
        String pkg = in.getStringExtra("p3.package");
        String cls = in.getStringExtra("p3.class");
        String action = in.getStringExtra("p3.action");
        String key = in.getStringExtra("p3.key");
        String value = in.getStringExtra("p3.value");
        String result;
        try {
            if (kind == null || pkg == null || cls == null) {
                result = "bad-args";
            } else if ("broadcast".equals(kind)) {
                Intent out = new Intent(action == null ? "" : action).setClassName(pkg, cls);
                if (key != null) out.putExtra(key, value == null ? "" : value);
                sendBroadcast(out);
                result = "sent";
            } else if ("activity".equals(kind)) {
                Intent out = new Intent(action == null ? Intent.ACTION_MAIN : action).setClassName(pkg, cls);
                if (key != null) out.putExtra(key, value == null ? "" : value);
                startActivity(out);
                result = "started";
            } else {
                result = "bad-kind";
            }
        } catch (SecurityException e) {
            result = "security";
        } catch (ActivityNotFoundException e) {
            result = "notfound";
        } catch (RuntimeException e) {
            result = "error:" + e.getClass().getSimpleName();
        }
        Log.i(TAG, "outcome kind=" + kind + " target=" + cls + " action=" + action + " result=" + result
                + " uid=" + Process.myUid() + " value_len=" + (value == null ? 0 : value.length()));
        finish();
    }
}
