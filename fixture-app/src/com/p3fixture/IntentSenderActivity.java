package com.p3fixture;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Parcelable;
import android.util.Log;
import android.widget.TextView;

import com.x8bit.bitwarden.data.autofill.model.AutofillSaveItem;
import com.x8bit.bitwarden.data.platform.manager.model.PasswordlessRequestData;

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
//   p3.shape      optional typed shape: passwordless | save-login | selection (see addShape)
//   p3.f0..p3.f2  the shape's string fields (empty means null)
//
// Two request protocols share this class (the OpenTodo cases and the Bitwarden cases each use their own):
//   - simple (p3.kind present, no p3.component): p3.kind "broadcast" | "activity", p3.class, p3.package, p3.action,
//     p3.key, p3.value. It logs "outcome kind=... result=sent|started|security|notfound|bad-args|bad-kind|error:..." (see
//     sendSimple) and finishes.
//   - component (p3.component present): the protocol described above.
//
// Log tag P3FIX. The sender logs key names and value lengths only, never a value and never the data string:
//   sender uid=<n> component=<c> action=<a|none> data_scheme=<s|none> data_len=<n> extras=<k,...> lengths=<n,...>
//   sender shape=<name> lengths=<f0>,<f1>,<f2>
//   sender outcome=started|ActivityNotFoundException|SecurityException|bad-component|no-component|bad-shape
//   sender result code=<n> data=<true|false>
public class IntentSenderActivity extends Activity {
    private static final String TAG = "P3FIX";
    private static final int REQUEST = 1;
    private static final int MAX_PAIRS = 8;
    private boolean waitingForResult = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent first = getIntent();
        if (first != null && first.getStringExtra("p3.kind") != null && first.getStringExtra("p3.component") == null) {
            sendSimple(first);
            finish();
            return;
        }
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
        String shape = request.getStringExtra("p3.shape");
        if (shape != null) {
            addShape(out, shape, request);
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

    // The simple protocol (OpenTodo intent cases). "sent" means the call returned, not that the target ran.
    private void sendSimple(Intent in) {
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
                + " uid=" + android.os.Process.myUid() + " value_len=" + (value == null ? 0 : value.length()));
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

    // Typed shapes (round 2). The save-login and passwordless classes are in fixture-app/parcel with their fully qualified
    // names and field order, so the app reads them with its own class. The selection class is the release build's renamed
    // class ch0 (see newReleaseSelection). Fields come as p3.f0..p3.f2 strings. An empty field
    // is null. An unknown enum name or an unknown shape is refused and logged as bad-shape, never sent.
    private void addShape(Intent out, String shape, Intent request) {
        String f0 = request.getStringExtra("p3.f0");
        String f1 = request.getStringExtra("p3.f1");
        String f2 = request.getStringExtra("p3.f2");
        String f0n = nonEmpty(f0);
        String f1n = nonEmpty(f1);
        String f2n = nonEmpty(f2);
        Log.i(TAG, "sender shape=" + shape + " lengths=" + lengthOf(f0) + "," + lengthOf(f1) + "," + lengthOf(f2));
        try {
            if ("passwordless".equals(shape)) {
                out.putExtra("notificationData", new PasswordlessRequestData(f0n, f1n));
            } else if ("save-login".equals(shape)) {
                out.putExtra("autofill-save-item-data", new AutofillSaveItem.Login(f0n, f1n, f2n));
            } else if ("selection".equals(shape)) {
                Bundle bundle = new Bundle();
                bundle.putParcelable("autofill-selection-data", newReleaseSelection(f0n, f1n, f2n));
                out.putExtra("autofill-bundle-key", bundle);
            } else {
                Log.i(TAG, "sender outcome=bad-shape");
            }
        } catch (IllegalArgumentException | NullPointerException | ReflectiveOperationException e) {
            Log.i(TAG, "sender outcome=bad-shape");
        }
    }

    /**
     * The selection parcel of the release build: the class is ch0 (fixture-app/parcel/ch0.java names the dex evidence). It is in
     * the default package, so it is reached by name. An unknown enum name is refused by the class (IllegalArgumentException,
     * wrapped by reflection), and the shape is then bad-shape.
     */
    private static Parcelable newReleaseSelection(String framework, String type, String uri)
            throws ReflectiveOperationException {
        Class<?> cls = Class.forName("ch0");
        return (Parcelable) cls.getConstructor(String.class, String.class, String.class).newInstance(framework, type, uri);
    }

    private static String nonEmpty(String value) {
        return value == null || value.isEmpty() ? null : value;
    }

    private static int lengthOf(String value) {
        return value == null ? 0 : value.length();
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
