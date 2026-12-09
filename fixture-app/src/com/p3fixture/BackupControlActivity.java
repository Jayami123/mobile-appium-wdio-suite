package com.p3fixture;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;
import android.widget.TextView;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

// Test fixture, never a product APK. The application has allowBackup=true. On create it writes files/sentinel.txt,
// so the backup positive control has known content to find in the local transport dataset.
public class BackupControlActivity extends Activity {
    private static final String TAG = "P3FIX";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        File file = new File(getFilesDir(), "sentinel.txt");
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write("P3-SENTINEL".getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            Log.e(TAG, "sentinel write failed: " + e.getClass().getSimpleName());
        }
        TextView view = new TextView(this);
        view.setText("P3 backup control");
        setContentView(view);
    }
}
