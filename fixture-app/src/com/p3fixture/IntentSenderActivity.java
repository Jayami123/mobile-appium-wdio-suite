package com.p3fixture;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

// Test fixture, never a product APK. An exported caller: the adb shell starts this activity with `am start` and the
// activity fires a configured intent to a target component. The intent is sent from THIS app's uid, so the target sees
// a third-party caller, not the shell (an `am` run as root would make every component look exported).
//
// Extras read from the intent that starts this activity (all strings):
//   p3.component  required, flattened "pkg/class" (ComponentName.unflattenFromString, so ".Class" works)
//   p3.action     optional action
//   p3.data       optional data URI, parsed with Uri.parse
//   p3.result     "1" to use startActivityForResult and log the result code
//   p3.k0..p3.k7 and p3.v0..p3.v7  optional string extras, pairs by index
//
// Log tag P3FIX. The sender logs key names and value lengths only, never a value and never the data string:
//   sender uid=<n> component=<c> action=<a|none> data_scheme=<s|none> data_len=<n> extras=<k,...> lengths=<n,...>
//   sender outcome=started|ActivityNotFoundException|SecurityException|bad-component|no-component
//   sender result code=<n> data=<true|false>
public class IntentSenderActivity extends Activity {
    private static final String TAG = "P3FIX";
    private static final int REQUEST = 1;
    private static final int MAX_PAIRS = 8;
    private boolean waitingForResult = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        TextView view = new TextView(this);
        view.setText("P3 intent sender");
        setContentView(view);
        send(getIntent());
    }

    private void send(Intent request) {
        String component = request == null ? null : request.getStringExtra("p3.component");
        if (component == null) {
            Log.i(TAG, "sender outcome=no-component");
            finish();
            return;
        }
        ComponentName target = ComponentName.unflattenFromString(component);
        if (target == null) {
            Log.i(TAG, "sender outcome=bad-component");
            finish();
            return;
        }
        Intent out = new Intent();
        out.setComponent(target);
        String action = request.getStringExtra("p3.action");
        if (action != null) {
            out.setAction(action);
        }
        String data = request.getStringExtra("p3.data");
        if (data != null) {
            out.setData(Uri.parse(data));
        }
        List<String> keys = new ArrayList<>();
        List<Integer> lengths = new ArrayList<>();
        for (int i = 0; i < MAX_PAIRS; i++) {
            String key = request.getStringExtra("p3.k" + i);
            String value = request.getStringExtra("p3.v" + i);
            if (key == null || value == null) {
                continue;
            }
            out.putExtra(key, value);
            keys.add(key);
            lengths.add(value.length());
        }
        Uri uri = out.getData();
        Log.i(TAG, "sender uid=" + android.os.Process.myUid()
                + " component=" + component
                + " action=" + (action == null ? "none" : action)
                + " data_scheme=" + (uri == null || uri.getScheme() == null ? "none" : uri.getScheme())
                + " data_len=" + (data == null ? 0 : data.length())
                + " extras=" + String.join(",", keys)
                + " lengths=" + joinInts(lengths));
        boolean forResult = "1".equals(request.getStringExtra("p3.result"));
        try {
            if (forResult) {
                waitingForResult = true;
                startActivityForResult(out, REQUEST);
            } else {
                startActivity(out);
            }
            Log.i(TAG, "sender outcome=started");
        } catch (ActivityNotFoundException e) {
            Log.i(TAG, "sender outcome=ActivityNotFoundException");
            waitingForResult = false;
        } catch (SecurityException e) {
            Log.i(TAG, "sender outcome=SecurityException");
            waitingForResult = false;
        }
        if (!waitingForResult) {
            finish();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST) {
            Log.i(TAG, "sender result code=" + resultCode + " data=" + (data != null));
            waitingForResult = false;
            finish();
        }
    }

    private static String joinInts(List<Integer> values) {
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < values.size(); i++) {
            if (i > 0) {
                out.append(',');
            }
            out.append(values.get(i));
        }
        return out.toString();
    }
}
